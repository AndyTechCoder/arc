#include <assert.h>
#include "../../src/mac/historyTouch.h"

int main(void) {
  ArcHistoryTouch pair = {0};
  assert(!pairHistoryTouch(&pair, 0.0));
  advanceHistoryTouch(&pair, true, 0.5, 0.5, 3.0);
  assert(!pairHistoryTouch(&pair, 3.2));
  assert(pairHistoryTouch(&pair, 3.01));
  advanceHistoryTouch(&pair, false, 0.54, 0.502, 3.03);
  assert(fabs(historyProgress(&pair, true) + 0.5) < 0.000001);
  assert(fabs(historyProgress(&pair, false) - 0.5) < 0.000001);
  advanceHistoryTouch(&pair, false, 0.59, 0.5, 3.06);
  assert(historyProgress(&pair, true) == -1);
  advanceHistoryTouch(&pair, false, 0.52, 0.5, 3.10);
  assert(fabs(historyProgress(&pair, true) + 0.25) < 0.000001);
  // A diagonal excursion remains cancelled even if the fingers come back.
  advanceHistoryTouch(&pair, false, 0.52, 0.52, 3.11);
  assert(isnan(historyProgress(&pair, true)));
  advanceHistoryTouch(&pair, false, 0.8, 0.5, 3.12);
  assert(isnan(historyProgress(&pair, true)));
  advanceHistoryTouch(&pair, true, 0.7, 0.5, 5.0);
  assert(!pair.linked && !pair.cancelled);
  assert(pairHistoryTouch(&pair, 5.02));
  advanceHistoryTouch(&pair, false, 0.5, 0.5, 5.07);
  assert(historyProgress(&pair, true) == 1);
  return 0;
}
