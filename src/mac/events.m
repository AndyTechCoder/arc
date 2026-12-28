// Apple Event transport. The Cocoa thread only moves descriptors. Object
// lookup and browser actions run on the ordinary Node event loop, with no
// nested run loop and no synchronous calls into web content.
#import <AppKit/AppKit.h>
#include <node_api.h>
#include <string.h>


static NSString *tag(uint32_t code) {
  uint32_t big = CFSwapInt32HostToBig(code);
  return [[NSString alloc] initWithBytes:&big length:4 encoding:NSISOLatin1StringEncoding];
}

static uint32_t codeOf(NSString *tag) {
  NSData *text = [tag dataUsingEncoding:NSISOLatin1StringEncoding];
  uint32_t big = 0;
  if (text.length == 4) [text getBytes:&big length:4];
  return CFSwapInt32BigToHost(big);
}

// Preserve object references as data. Never evaluate incoming specifiers
// through Cocoa KVC, and never coerce an alias or file bookmark.
static id readValue(NSAppleEventDescriptor *value, int depth, int *remaining) {
  if (!value) return NSNull.null;
  if (depth > 28 || --*remaining < 0) return nil;
  DescType type = value.descriptorType;
  switch (type) {
    case 'null': return NSNull.null;
    case 'true': case 'fals': case 'bool': return value.booleanValue ? @YES : @NO;
    case 'long': case 'shor': return @(value.int32Value);
    case 'type': return tag(value.typeCodeValue);
    case 'enum': return tag(value.enumCodeValue);
    case 'prop': case 'abso': case 'rele': case 'rel ': case 'kpos': case 'posi': {
      uint32_t code = 0;
      if (value.data.length != 4) return nil;
      [value.data getBytes:&code length:4];
      return tag(code);
    }
    case 'exmn': case 'ccnt': return @{@"$":tag(type)};
    case 'utxt': case 'utf8': case 'TEXT': case 'ut16': case 'cstr': case 'pstr':
      return value.stringValue;
    case 'list': {
      NSMutableArray *items = [NSMutableArray array];
      for (NSInteger i=1; i <= value.numberOfItems; i++) {
        id item = readValue([value descriptorAtIndex:i], depth+1, remaining);
        if (!item) return nil;
        [items addObject:item];
      }
      return items;
    }
    case 'obj ': case 'reco': case 'insl': case 'cmpd': case 'logi': case 'rang': {
      NSAppleEventDescriptor *record = type == 'reco' ? value : [value coerceToDescriptorType:'reco'];
      if (!record) return nil;
      NSMutableDictionary *obj = [NSMutableDictionary dictionaryWithObject:tag(type) forKey:@"$"];
      for (NSInteger i=1; i <= record.numberOfItems; i++) {
        AEKeyword key = [record keywordForDescriptorAtIndex:i];
        id item = readValue([record descriptorForKeyword:key], depth+1, remaining);
        if (!item) return nil;
        obj[tag(key)] = item;
      }
      return obj;
    }
    default: return nil;
  }
}

static NSAppleEventDescriptor *writeValue(id value) {
  if (!value || value == NSNull.null) return [NSAppleEventDescriptor descriptorWithTypeCode:'msng'];
  if ([value isKindOfClass:NSString.class]) return [NSAppleEventDescriptor descriptorWithString:value];
  if ([value isKindOfClass:NSNumber.class]) {
    if (CFGetTypeID((__bridge CFTypeRef)value) == CFBooleanGetTypeID())
      return [NSAppleEventDescriptor descriptorWithBoolean:[value boolValue]];
    return [NSAppleEventDescriptor descriptorWithInt32:[value intValue]];
  }
  if ([value isKindOfClass:NSArray.class]) {
    NSAppleEventDescriptor *out = [NSAppleEventDescriptor listDescriptor];
    for (id element in value) [out insertDescriptor:writeValue(element) atIndex:0];
    return out;
  }
  if (![value isKindOfClass:NSDictionary.class]) return NSAppleEventDescriptor.nullDescriptor;
  if (value[@"code"]) return [NSAppleEventDescriptor descriptorWithTypeCode:codeOf(value[@"code"])];
  NSAppleEventDescriptor *out = [NSAppleEventDescriptor recordDescriptor];
  if (value[@"ref"]) {
    [out setDescriptor:[NSAppleEventDescriptor descriptorWithTypeCode:codeOf(value[@"ref"])] forKeyword:'want'];
    [out setDescriptor:[NSAppleEventDescriptor descriptorWithEnumCode:'ID  '] forKeyword:'form'];
    [out setDescriptor:writeValue(value[@"id"]) forKeyword:'seld'];
    [out setDescriptor:value[@"parent"] ? writeValue(value[@"parent"]) : NSAppleEventDescriptor.nullDescriptor forKeyword:'from'];
    return [out coerceToDescriptorType:'obj '] ?: NSAppleEventDescriptor.nullDescriptor;
  }
  for (NSString *key in value)
    [out setDescriptor:writeValue(value[key]) forKeyword:codeOf(key)];
  return out;
}

static void sendError(NSAppleEventDescriptor *reply, int code, NSString *message) {
  [reply setParamDescriptor:[NSAppleEventDescriptor descriptorWithInt32:code] forKeyword:'errn'];
  [reply setParamDescriptor:[NSAppleEventDescriptor descriptorWithString:message] forKeyword:'errs'];
}

typedef void (^EventCompletion)(NSDictionary *);
static void writeReply(NSAppleEventDescriptor *reply, NSDictionary *result) {
  if (!reply || reply.descriptorType == 'null') return;
  @try {
    if (!result) sendError(reply, -1712, @"The browser did not answer in time.");
    else if (result[@"error"]) sendError(reply, [result[@"code"] intValue], result[@"error"]);
    else if (result[@"value"]) [reply setParamDescriptor:writeValue(result[@"value"]) forKeyword:'----'];
  } @catch (NSException *exception) {
    sendError(reply, -1700, @"The result could not be converted.");
  }
}

@interface ArcEventReceiver : NSObject
@property(nonatomic, strong) NSMutableDictionary<NSNumber *,EventCompletion> *waiting;
@property(nonatomic, assign) napi_threadsafe_function delivery;
@property(nonatomic, assign) uint32_t serial;
- (void)accept:(NSAppleEventDescriptor *)event reply:(NSAppleEventDescriptor *)reply;
- (void)finish:(NSNumber *)token result:(NSDictionary *)result;
@end

static ArcEventReceiver *receiver;
static const uint32_t commands[][2] = {
  {'core','getd'}, {'core','setd'}, {'core','doex'}, {'core','cnte'},
  {'core','crel'}, {'core','clos'}, {'CrSe','lect'}, {'SpaF','ocus'},
  {'CrSu','Back'}, {'CrSu','Fwd '}, {'CrSu','Rlod'}, {'CrSu','stop'}, {'CrSu','ExJa'}
};
static const size_t commandCount = sizeof(commands)/sizeof(commands[0]);

@implementation ArcEventReceiver
- (void)finish:(NSNumber *)token result:(NSDictionary *)result {
  EventCompletion completion = self.waiting[token];
  if (!completion) return;
  [self.waiting removeObjectForKey:token];
  completion(result);
}

- (void)deliver:(NSData *)json token:(NSNumber *)token completion:(EventCompletion)completion {
  if (!self.delivery || self.waiting.count >= 32) {
    completion(nil);
    return;
  }
  self.waiting[token] = completion;
  void *payload = (__bridge_retained void *)json;
  if (napi_call_threadsafe_function(self.delivery, payload, napi_tsfn_nonblocking) != napi_ok) {
    (void)CFBridgingRelease(payload);
    [self finish:token result:nil];
    return;
  }
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 25 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
    [self finish:token result:nil];
  });
}

- (void)accept:(NSAppleEventDescriptor *)event reply:(NSAppleEventDescriptor *)reply {
  @autoreleasepool {
    if (event.data.length > 512 * 1024) {
      sendError(reply, -1700, @"This Apple Event is too large.");
      return;
    }
    NSNumber *token;
    @synchronized (self) {
      token = @(self.serial + 1);
      self.serial = token.unsignedIntValue;
    }
    NSData *json = nil;
    @try {
      NSMutableDictionary *body = [@{@"token":token, @"command":[tag(event.eventClass)
        stringByAppendingString:tag(event.eventID)]} mutableCopy];
      const uint32_t fields[] = { '----', 'kocl', 'prdt', 'data', 'insh', 'JvSc', 'subj' };
      int remaining = 1024;
      for (size_t i=0; i<sizeof(fields)/sizeof(fields[0]); i++) {
        uint32_t key = fields[i];
        NSAppleEventDescriptor *source = key == 'subj' ? [event attributeDescriptorForKeyword:key] :
                                      [event paramDescriptorForKeyword:key];
        if (!source) continue;
        id item = readValue(source, 0, &remaining);
        if (!item) {
          sendError(reply, -1700, @"Unsupported Apple Event value.");
          return;
        }
        body[tag(key)] = item;
      }
      json = [NSJSONSerialization dataWithJSONObject:body options:0 error:NULL];
    } @catch (NSException *exception) {
      json = nil;
    }
    if (!json || json.length > 512 * 1024) {
      sendError(reply, -1700, @"Invalid Apple Event.");
      return;
    }
    if (!NSThread.isMainThread) {
      // The event manager dispatches an event sent within our process on
      // the sender's worker. Return that reply on its original stack.
      // Never wait for this semaphore on AppKit's thread.
      dispatch_semaphore_t signal = dispatch_semaphore_create(0);
      __block NSDictionary *answer;
      dispatch_async(dispatch_get_main_queue(), ^{
        [self deliver:json token:token completion:^(NSDictionary *result) {
          answer = result;
          dispatch_semaphore_signal(signal);
        }];
      });
      if (dispatch_semaphore_wait(signal, dispatch_time(DISPATCH_TIME_NOW, 26 * NSEC_PER_SEC)) == 0)
        writeReply(reply, answer);
      else sendError(reply, -1712, @"The browser did not answer in time.");
      return;
    }
    NSAppleEventManager *manager = NSAppleEventManager.sharedAppleEventManager;
    NSAppleEventManagerSuspensionID sid = [manager suspendCurrentAppleEvent];
    if (!sid) {
      sendError(reply, -1712, @"Could not defer this Apple Event.");
      return;
    }
    [self deliver:json token:token completion:^(NSDictionary *result) {
      @try {
        writeReply([manager replyAppleEventForSuspensionID:sid], result);
      } @finally {
        [manager resumeWithSuspensionID:sid];
      }
    }];
  }
}
@end

static void deliver(napi_env env, napi_value callback, void *context, void *data) {
  @autoreleasepool {
    NSData *json = CFBridgingRelease(data);
    if (!env || !callback) return;
    napi_value arg, target;
    if (napi_create_string_utf8(env, json.bytes, json.length, &arg) == napi_ok &&
        napi_get_undefined(env, &target) == napi_ok)
      napi_call_function(env, target, callback, 1, &arg, NULL);
  }
}

static void cleanup(void *unused) {
  NSAppleEventManager *manager = NSAppleEventManager.sharedAppleEventManager;
  for (size_t i=0; i<commandCount; i++)
    [manager removeEventHandlerForEventClass:commands[i][0] andEventID:commands[i][1]];
  for (NSNumber *token in receiver.waiting.allKeys) [receiver finish:token result:nil];
  if (receiver.delivery) napi_release_threadsafe_function(receiver.delivery, napi_tsfn_abort);
  receiver.delivery = NULL;
  receiver = nil;
}

static napi_value beginReceivingEvents(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value callback, name, result;
  napi_threadsafe_function delivery;
  if (!NSThread.isMainThread || !NSApp || receiver ||
      napi_get_cb_info(env, info, &argc, &callback, NULL, NULL) != napi_ok || argc != 1 ||
      napi_create_string_utf8(env, "Apple Events", NAPI_AUTO_LENGTH, &name) != napi_ok ||
      napi_create_threadsafe_function(env, callback, NULL, name, 32, 1, NULL, NULL,
                                     NULL, deliver, &delivery) != napi_ok)
    return NULL;
  napi_unref_threadsafe_function(env, delivery);
  receiver = [ArcEventReceiver new];
  receiver.waiting = [NSMutableDictionary dictionary];
  receiver.delivery = delivery;
  NSAppleEventManager *manager = NSAppleEventManager.sharedAppleEventManager;
  for (size_t i=0; i<commandCount; i++) {
    [manager setEventHandler:receiver andSelector:@selector(accept:reply:)
               forEventClass:commands[i][0] andEventID:commands[i][1]];
  }
  napi_add_env_cleanup_hook(env, cleanup, NULL);
  napi_get_boolean(env, true, &result);
  return result;
}

static napi_value reply(napi_env env, napi_callback_info info) {
  size_t argc = 2, size = 0;
  uint32_t token = 0;
  napi_value args[2], result;
  if (!NSThread.isMainThread || !receiver ||
      napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc != 2 ||
      napi_get_value_uint32(env, args[0], &token) != napi_ok ||
      napi_get_value_string_utf8(env, args[1], NULL, 0, &size) != napi_ok ||
      !receiver.waiting[@(token)]) return NULL;
  NSDictionary *response = nil;
  if (size <= 8 * 1024 * 1024) {
    NSMutableData *buffer = [NSMutableData dataWithLength:size + 1];
    if (napi_get_value_string_utf8(env, args[1], buffer.mutableBytes, size+1, NULL) == napi_ok) {
      buffer.length = size;
      id parsed = [NSJSONSerialization JSONObjectWithData:buffer options:0 error:NULL];
      if ([parsed isKindOfClass:NSDictionary.class]) response = parsed;
    }
  }
  [receiver finish:@(token) result:response ?: @{@"error":@"Reply too large.", @"code":@(-1719)}];
  napi_get_undefined(env, &result);
  return result;
}

// Arc's window index is Cocoa's orderedIndex. Read a single AppKit
// snapshot for the browser windows supplied by the main process. Do
// not count Settings or transient panels in the public Apple Event list.
static NSWindow *scriptWindow(napi_env env, napi_value view) {
  void *bytes = NULL, *pointer = NULL;
  size_t size = 0;
  if (napi_get_buffer_info(env, view, &bytes, &size) != napi_ok ||
      size != sizeof(pointer) || !bytes) return nil;
  memcpy(&pointer, bytes, sizeof(pointer));
  return ((__bridge NSView *)pointer).window;
}

static napi_value windowOrder(napi_env env, napi_callback_info info) {
  size_t count = 1;
  napi_value views, result;
  uint32_t length;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, &views, NULL, NULL) != napi_ok || count != 1 ||
      napi_get_array_length(env, views, &length) != napi_ok ||
      napi_create_array_with_length(env, length, &result) != napi_ok) return NULL;
  NSArray<NSWindow *> *ordered = NSApp.orderedWindows;
  for (uint32_t i = 0; i < length; ++i) {
    napi_value view, rank;
    if (napi_get_element(env, views, i, &view) != napi_ok) return NULL;
    NSWindow *window = scriptWindow(env, view);
    NSUInteger index = window ? [ordered indexOfObjectIdenticalTo:window] : NSNotFound;
    if (napi_create_int32(env, index == NSNotFound ? -1 : (int32_t)index, &rank) != napi_ok ||
        napi_set_element(env, result, i, rank) != napi_ok) return NULL;
  }
  return result;
}

static napi_value moveWindow(napi_env env, napi_callback_info info) {
  size_t count = 2;
  napi_value args[2], result;
  bool moved = false;
  if (NSThread.isMainThread &&
      napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 2) {
    NSWindow *window = scriptWindow(env, args[0]);
    NSWindow *target = scriptWindow(env, args[1]);
    NSArray<NSWindow *> *ordered = NSApp.orderedWindows;
    if (window && target && [ordered containsObject:window] && [ordered containsObject:target]) {
      @try {
        window.orderedIndex = target.orderedIndex;
        moved = true;
      } @catch (NSException *exception) {
        moved = false;
      }
    }
  }
  if (napi_get_boolean(env, moved, &result) != napi_ok) return NULL;
  return result;
}

bool registerAppleEvents(napi_env env, napi_value exports) {
  napi_value fn;
  return napi_create_function(env, "windowOrder", NAPI_AUTO_LENGTH, windowOrder, NULL, &fn) == napi_ok &&
         napi_set_named_property(env, exports, "windowOrder", fn) == napi_ok &&
         napi_create_function(env, "moveWindow", NAPI_AUTO_LENGTH, moveWindow, NULL, &fn) == napi_ok &&
         napi_set_named_property(env, exports, "moveWindow", fn) == napi_ok &&
         napi_create_function(env, "listen", NAPI_AUTO_LENGTH, beginReceivingEvents, NULL, &fn) == napi_ok &&
         napi_set_named_property(env, exports, "listen", fn) == napi_ok &&
         napi_create_function(env, "reply", NAPI_AUTO_LENGTH, reply, NULL, &fn) == napi_ok &&
         napi_set_named_property(env, exports, "reply", fn) == napi_ok;
}
