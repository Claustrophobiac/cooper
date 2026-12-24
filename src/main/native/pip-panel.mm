// Minimal macOS N-API addon for two things Electron doesn't offer:
// - setPreventsActivation marks the floating PiP panel window non-activating so
//   clicking its controls (e.g. Close) never brings Cooper's main window
//   forward over other apps on macOS 27+ (electron/electron#53889).
// - watchScrollTouch reports fingers landing on and leaving the trackpad while
//   scrolling, so a swipe is decided on the real lift.
#include <node_api.h>
#import <Cocoa/Cocoa.h>

@interface NSWindow (CooperNonActivatingPanel)
- (void)_setPreventsActivation:(BOOL)prevents;
@end

static napi_value SetPreventsActivation(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value args[2];
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok) {
    napi_value res;
    napi_get_boolean(env, false, &res);
    return res;
  }

  bool ok = false;
  if (argc >= 1) {
    bool isBuffer = false;
    if (napi_is_buffer(env, args[0], &isBuffer) == napi_ok && isBuffer) {
      void* data = nullptr;
      size_t len = 0;
      if (napi_get_buffer_info(env, args[0], &data, &len) == napi_ok && data && len >= sizeof(void*)) {
        bool prevents = true;
        if (argc >= 2) {
          bool parsed = true;
          if (napi_get_value_bool(env, args[1], &parsed) == napi_ok) {
            prevents = parsed;
          }
        }
        @autoreleasepool {
          NSView* view = *reinterpret_cast<NSView* const*>(data);
          NSWindow* window = view ? [view window] : nil;
          if (window && [window isKindOfClass:[NSWindow class]] &&
              [window respondsToSelector:@selector(_setPreventsActivation:)]) {
            [window _setPreventsActivation:(prevents ? YES : NO)];
            ok = true;
          }
        }
      }
    }
  }

  napi_value result;
  napi_get_boolean(env, ok, &result);
  return result;
}

// What a scroll event says about the fingers. Momentum says nothing new.
enum ScrollTouch { kLifted = 0, kTouching = 1, kNoTouch = 2 };

static id scrollMonitor = nil;
static napi_threadsafe_function scrollCallback = nullptr;

static void CallScrollTouch(napi_env env, napi_value fn, void*, void* data) {
  if (!env || !fn) return;
  napi_value undefined, arg;
  napi_get_undefined(env, &undefined);
  napi_create_int32(env, static_cast<int32_t>(reinterpret_cast<intptr_t>(data)), &arg);
  napi_call_function(env, undefined, fn, 1, &arg, nullptr);
}

static void StopScrollTouch(void*) {
  if (scrollMonitor) [NSEvent removeMonitor:scrollMonitor];
  scrollMonitor = nil;
  scrollCallback = nullptr;
}

// watchScrollTouch(callback): 1 fingers down, 0 lifted, 2 a device without touch.
// Only sees Cooper's own events, and calls back only when the answer changes.
static napi_value WatchScrollTouch(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value fn, name, result;
  napi_get_boolean(env, false, &result);
  if (scrollMonitor || napi_get_cb_info(env, info, &argc, &fn, nullptr, nullptr) != napi_ok || argc < 1) return result;
  napi_create_string_utf8(env, "cooper-scroll-touch", NAPI_AUTO_LENGTH, &name);
  if (napi_create_threadsafe_function(env, fn, nullptr, name, 0, 1, nullptr, nullptr, nullptr, CallScrollTouch,
                                      &scrollCallback) != napi_ok) return result;
  napi_unref_threadsafe_function(env, scrollCallback);
  napi_add_env_cleanup_hook(env, StopScrollTouch, nullptr);

  __block int last = -1;
  scrollMonitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskScrollWheel handler:^NSEvent*(NSEvent* event) {
    int touch = -1;
    if (event.phase & NSEventPhaseBegan) touch = kTouching;
    else if (event.phase & (NSEventPhaseEnded | NSEventPhaseCancelled)) touch = kLifted;
    else if (event.phase == NSEventPhaseNone && event.momentumPhase == NSEventPhaseNone) touch = kNoTouch;
    // A second landing always counts, even if the lift before it was missed.
    if (touch >= 0 && (touch != last || touch == kTouching) && scrollCallback) {
      last = touch;
      napi_call_threadsafe_function(scrollCallback, reinterpret_cast<void*>(static_cast<intptr_t>(touch)),
                                    napi_tsfn_nonblocking);
    }
    return event;
  }];
  napi_get_boolean(env, scrollMonitor != nil, &result);
  return result;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_value fn;
  napi_create_function(env, "setPreventsActivation", NAPI_AUTO_LENGTH, SetPreventsActivation, nullptr, &fn);
  napi_set_named_property(env, exports, "setPreventsActivation", fn);
  napi_create_function(env, "watchScrollTouch", NAPI_AUTO_LENGTH, WatchScrollTouch, nullptr, &fn);
  napi_set_named_property(env, exports, "watchScrollTouch", fn);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
