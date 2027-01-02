#pragma once

#include "../app/TryMake.h"

// The sequencer's variables are on the heap, and only while it is open. Each of its
// files keeps them in a private `struct Data`, which `data` points to. SequencerMode.cpp
// allocates all of them before the sequencer opens, so nothing that runs while it is
// open has to check, and frees them after it closes.
namespace sequencer {

// False when memory has run out. Leaves an object that is already there alone.
template <typename Data, typename... Arguments>
bool allocate(Data*& data, Arguments&&... arguments) {
  if (!data) data = tryMake<Data>(std::forward<Arguments>(arguments)...).release();
  return data;
}

template <typename Data>
void release(Data*& data) {
  if (data) DestroyAndFree()(data);
  data = nullptr;
}

}  // namespace sequencer
