#pragma once

#include "../FirmwareModule.h"

// From tuning, layout, key and scale to what each of the 140 buttons plays.
//
// What to call after changing something:
//
//   layout, its rotation or mirroring   updateLayoutAndRotate()  (MenuAndDisplay.h)
//   key, scale or Scale Lock            applyScale()
//   transpose                           assignPitches(), applyScale() and
//                                       updateSynthWithNewFreqs() (SynthAudio.h)
//   tuning                              keepKeyInsideTuning(), then
//                                       rebuildRuntimeStateFromCurrentSelection()
//   MPE or MIDI channels                refreshMidiRouting()     (MidiRouting.h)
//   colors or brightness only           setLEDcolorCodes()       (LedRender.h)
//   which way up the board is           applyDeviceDisplayRotation() (MenuAndDisplay.h)

// Steps: each button's distance from the layout's center button. Ends by
// calling the two below.
void applyLayout();
// Marks the buttons that are in the scale, and refreshes their colors.
void applyScale();
// Each button's MIDI note, pitch bend and frequency.
void assignPitches();
// A key is a step of the tuning. After a change of tuning, moves it into the
// new one's range, where the same note name repeats every cycle.
void keepKeyInsideTuning();

bool hexIsInCurrentScale(byte hexIndex);
void restoreDefaultVisibleButtonRoles();
void applyUserGeometryButtonOverrides();
