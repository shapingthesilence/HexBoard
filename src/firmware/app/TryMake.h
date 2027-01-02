#pragma once

#include <cstdlib>
#include <memory>
#include <new>
#include <utility>

// Makes an object on the heap, or returns null when memory has run out. Use this
// wherever the firmware can refuse instead: with exceptions off, both forms of
// `new`, also new (std::nothrow), stop the board.
struct DestroyAndFree {
  template <typename T>
  void operator()(T* object) const { object->~T(); free(object); }
};
template <typename T>
using HeapPtr = std::unique_ptr<T, DestroyAndFree>;

template <typename T, typename... Arguments>
HeapPtr<T> tryMake(Arguments&&... arguments) {
  void* memory = malloc(sizeof(T));
  return HeapPtr<T>(memory ? new (memory) T(std::forward<Arguments>(arguments)...) : nullptr);
}
