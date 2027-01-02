#pragma once

// The Synth page's row for the current sound's app, and the list of the app's own
// settings that it opens. See synth/SynthAppEngine.h.
extern char synthAppMenuLabel[40];
void updateSynthAppMenuLabel();
void openSynthAppMenu();
bool synthAppMenuIsOpen();
// After a change from elsewhere, if the list is open.
void refreshSynthAppMenu();
