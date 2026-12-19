// Minimal macOS N-API addon that marks Electron's floating PiP panel window
// non-activating so clicking its controls (e.g. Close) never brings Cooper's
// main window forward over other apps on macOS 27+ (electron/electron#53889).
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

static napi_value Init(napi_env env, napi_value exports) {
  napi_value fn;
  napi_create_function(env, "setPreventsActivation", NAPI_AUTO_LENGTH, SetPreventsActivation, nullptr, &fn);
  napi_set_named_property(env, exports, "setPreventsActivation", fn);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
