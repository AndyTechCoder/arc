// This function is also run in an extension's main world. Keep it
// self-contained, and fill in missing values only on existing modules.
// Values are the public Chrome extension API spellings (including the
// differences between history and webNavigation transitions).
export function extensionConstants(api = globalThis.chrome) {
  function add(target: unknown, fields: Record<string, unknown>) {
    if (!target || typeof target !== 'object' || !Object.isExtensible(target)) return
    for (const [key, value] of Object.entries(fields)) {
      if (!(key in target)) Reflect.set(target, key, value)
    }
  }
  function values(labels: string) {
    return Object.fromEntries(
      labels.split(' ').map((value) => [
        value
          .replace(/([a-z])([A-Z])/g, '$1_$2')
          .replaceAll('-', '_')
          .toUpperCase(),
        value,
      ]),
    )
  }
  add(api.tabs, { TAB_ID_NONE: -1, TAB_INDEX_NONE: -1 })
  add(api.windows, {
    CreateType: values('normal panel popup'),
    WindowState: values('fullscreen locked-fullscreen maximized minimized normal'),
    WindowType: values('app custom-tab devtools normal panel popup'),
  })
  add(api.extension, { ViewType: values('popup tab') })
  // Keep the earlier ColorEnum name for extensions already using it.
  const colors = values('blue cyan green grey orange pink purple red yellow')
  add(api.tabGroups, { Color: colors, ColorEnum: colors })
  add(api.sidePanel, { Side: values('left right') })
  add(api.contextMenus, {
    ContextType: values(
      'action all audio browser_action editable frame image launcher link page page_action selection tab video',
    ),
    ItemType: values('checkbox normal radio separator'),
  })
  add(api.bookmarks, {
    BookmarkTreeNodeUnmodifiable: values('managed'),
    FolderType: values('bookmarks-bar managed mobile other'),
    ROOT_NODE_ID: '0',
  })
  add(api.history, {
    TransitionType: values(
      'auto_bookmark auto_subframe auto_toplevel form_submit generated keyword keyword_generated link manual_subframe reload typed',
    ),
  })
  add(api.webNavigation, {
    TransitionQualifier: values('client_redirect forward_back from_address_bar server_redirect'),
    TransitionType: values(
      'auto_bookmark auto_subframe form_submit generated keyword keyword_generated link manual_subframe reload start_page typed',
    ),
  })
  add(api.downloads, {
    State: values('complete in_progress interrupted'),
    FilenameConflictAction: values('overwrite prompt uniquify'),
    HttpMethod: values('GET POST'),
    DangerType: values(
      'accepted accountCompromise allowlistedByPolicy asyncLocalPasswordScanning asyncScanning ' +
        'blockedScanFailed blockedTooLarge content deepScannedFailed deepScannedOpenedDangerous ' +
        'deepScannedSafe file forceSaveToGdrive forceSaveToOnedrive host passwordProtected ' +
        'promptForLocalPasswordScanning promptForScanning safe sensitiveContentBlock ' +
        'sensitiveContentWarning uncommon unwanted url',
    ),
    InterruptReason: values(
      'CRASH FILE_ACCESS_DENIED FILE_BLOCKED FILE_FAILED FILE_HASH_MISMATCH FILE_NAME_TOO_LONG ' +
        'FILE_NO_SPACE FILE_SAME_AS_SOURCE FILE_SECURITY_CHECK_FAILED FILE_TOO_LARGE FILE_TOO_SHORT ' +
        'FILE_TRANSIENT_ERROR FILE_VIRUS_INFECTED NETWORK_DISCONNECTED NETWORK_FAILED ' +
        'NETWORK_INVALID_REQUEST NETWORK_SERVER_DOWN NETWORK_TIMEOUT SERVER_BAD_CONTENT ' +
        'SERVER_CERT_PROBLEM SERVER_CONTENT_LENGTH_MISMATCH SERVER_CROSS_ORIGIN_REDIRECT ' +
        'SERVER_FAILED SERVER_FORBIDDEN SERVER_NO_RANGE SERVER_UNAUTHORIZED SERVER_UNREACHABLE ' +
        'USER_CANCELED USER_SHUTDOWN',
    ),
  })
  add(api.notifications, {
    PermissionLevel: values('denied granted'),
    TemplateType: values('basic image list progress'),
  })
  add(api.cookies, {
    OnChangedCause: values('evicted expired expired_overwrite explicit overwrite'),
    SameSiteStatus: values('lax no_restriction strict unspecified'),
  })
  add(api.tts, {
    EventType: values('cancelled end error interrupted marker pause resume sentence start word'),
    VoiceGender: values('female male'),
  })
  add(api.privacy, {
    IPHandlingPolicy: values(
      'default default_public_and_private_interfaces default_public_interface_only disable_non_proxied_udp',
    ),
  })
  for (const name of ['PageStateMatcher', 'ShowAction', 'ShowPageAction', 'SetIcon']) {
    const module = api.declarativeContent
    if (module && typeof Reflect.get(module, name) === 'function') {
      add(module, { [name + 'InstanceType']: values('declarativeContent.' + name) })
    }
  }
}
