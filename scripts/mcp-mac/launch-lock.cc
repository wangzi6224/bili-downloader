// The kernel releases flock when the bridge exits, including on a crash.
#include <cerrno>
#include <fcntl.h>
#include <node_api.h>
#include <string>
#include <sys/file.h>
#include <unistd.h>

static napi_value tryLock(napi_env env, napi_callback_info info) {
  napi_value path;
  size_t argc = 1, size = 0;
  napi_get_cb_info(env, info, &argc, &path, nullptr, nullptr);
  if (argc != 1 || napi_get_value_string_utf8(env, path, nullptr, 0, &size) != napi_ok) {
    napi_throw_type_error(env, nullptr, "Expected a lock file path");
    return nullptr;
  }
  std::string filename(size + 1, '\0');
  napi_get_value_string_utf8(env, path, filename.data(), filename.size(), &size);
  int fd = open(filename.c_str(), O_RDWR | O_CREAT | O_CLOEXEC | O_NOFOLLOW, 0600);
  if (fd < 0) {
    napi_throw_error(env, nullptr, "Cannot open the MCP startup lock");
    return nullptr;
  }
  if (flock(fd, LOCK_EX | LOCK_NB) != 0) {
    int error = errno;
    close(fd);
    if (error != EWOULDBLOCK) {
      napi_throw_error(env, nullptr, "Cannot acquire the MCP startup lock");
      return nullptr;
    }
    fd = -1;
  }
  napi_value result;
  napi_create_int32(env, fd, &result);
  return result;
}

NAPI_MODULE_INIT() {
  napi_value callback;
  napi_create_function(env, "tryLock", NAPI_AUTO_LENGTH, tryLock, nullptr, &callback);
  return callback;
}
