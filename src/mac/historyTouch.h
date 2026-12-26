#pragma once
#include <math.h>
#include <stdbool.h>

// AppKit's normalized positions are fractions of the physical trackpad.
// Keep only one two-finger gesture and forget it when the wheel stream ends.
typedef struct {
  bool valid, linked, cancelled;
  double startX, lastY, travel, vertical, updated;
} ArcHistoryTouch;

static inline void advanceHistoryTouch(ArcHistoryTouch *touch, bool began, double x,
                                       double y, double time) {
  if (began) {
    *touch = (ArcHistoryTouch){.valid = true, .startX = x, .lastY = y, .updated = time};
    return;
  }
  if (!touch->valid || touch->cancelled) return;
  touch->updated = time;
  touch->travel = x - touch->startX;
  touch->vertical += fabs(y - touch->lastY);
  touch->lastY = y;
}

// Only the matching precise horizontal wheel stream can accept this input.
// Unpaired wheels, including other devices, retain their own distance.
static inline bool pairHistoryTouch(ArcHistoryTouch *touch, double time) {
  if (!touch->valid || time < touch->updated - 0.02 || time - touch->updated > 0.15)
    return false;
  touch->linked = true;
  return true;
}

static inline double historyProgress(ArcHistoryTouch *touch, bool inverted) {
  double x = fabs(touch->travel), y = touch->vertical;
  if (y > 2 * x || (y > 0.01 && 1.3 * y > x) || y > 0.24) touch->cancelled = true;
  if (touch->cancelled) return NAN;
  // Match Chromium's Mac HistorySwiper. Expose bounded progress only.
  double progress = fmin(1.0, x / 0.08);
  return ((touch->travel < 0) != inverted) ? -progress : progress;
}

// A phased scroll with no two-finger contacts uses Cocoa points. Keep
// its unbounded sum so moving back after a long swipe correctly unwinds
// the distance beyond the edge. Send just the clipped value to the page.
typedef struct {
  bool cancelled;
  double horizontal, vertical;
} ArcHistoryWheel;

static inline double advanceHistoryWheel(ArcHistoryWheel *wheel, double x, double y) {
  if (wheel->cancelled) return NAN;
  wheel->horizontal -= x;
  wheel->vertical += y;
  double lateral = fabs(wheel->horizontal), vertical = fabs(wheel->vertical);
  if (!isfinite(lateral) || !isfinite(vertical) ||
      (vertical > 30 && vertical > 1.5 * lateral)) {
    wheel->cancelled = true;
    return NAN;
  }
  return fmin(1.0, fmax(-1.0, wheel->horizontal / 200.0));
}
