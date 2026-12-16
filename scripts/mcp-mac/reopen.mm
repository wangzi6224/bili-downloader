// Electron's activate callback can also run during launch. Only a reopen Apple
// event represents Finder/Dock asking an existing background instance to open.
#import <AppKit/AppKit.h>
#include <node_api.h>

static napi_value isReopen(napi_env env, napi_callback_info) {
  NSAppleEventDescriptor *event = NSAppleEventManager.sharedAppleEventManager.currentAppleEvent;
  napi_value result;
  napi_get_boolean(env, event.eventClass == kCoreEventClass &&
                         event.eventID == kAEReopenApplication, &result);
  return result;
}

NAPI_MODULE_INIT() {
  napi_value callback;
  napi_create_function(env, "isReopen", NAPI_AUTO_LENGTH, isReopen, nullptr, &callback);
  return callback;
}
