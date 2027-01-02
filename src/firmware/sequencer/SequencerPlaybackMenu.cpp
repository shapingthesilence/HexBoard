#include "SequencerPlaybackMenu.h"

#include "SequencerManagedNotes.h"
#include "SequencerMemory.h"
#include "SequencerOverlay.h"
#include "SequencerPlaybackSettings.h"
#include "SequencerStorage.h"
#include "SequencerTransport.h"
#include "../menu/MenuAndDisplay.h"

namespace sequencer {
namespace {

const GEMSpinnerBoundariesByte stepCountBoundaries = {
  1,
  kActiveStepCountMin,
  kActiveStepCountMax
};

const GEMSpinnerBoundariesByte tempoBoundaries = {
  1,
  kPlaybackTempoMin,
  kPlaybackTempoMax
};

const SelectOptionByte directionOptions[] = {
  { "Forward", kDirectionForward },
  { "Backward", kDirectionBackward },
  { "Ping-Pong", kDirectionPingPong },
  { "Random", kDirectionRandom },
  { "Brownian", kDirectionBrownian },
  { "Drunk", kDirectionDrunk }
};

const SelectOptionByte tapPreviewOptions[] = {
  { "Off", kTapPreviewOff },
  { "On", kTapPreviewOn }
};

const SelectOptionByte playTypeOptions[] = {
  { "MIDI", kPlayTypeMidi },
  { "OB Synth", kPlayTypeObSynth }
};

const SelectOptionByte monophonicOptions[] = {
  { "Off", kMonophonicModeOff },
  { "On", kMonophonicModeOn }
};

const SelectOptionByte clockSourceOptions[] = {
  { "Internal", kClockSourceInternal },
  { "External MIDI", kClockSourceExternalMidi }
};

const SelectOptionByte sendClockOptions[] = {
  { "Off", kSendClockOff },
  { "On", kSendClockOn }
};

const SelectOptionByte sendTransportOptions[] = {
  { "Off", kSendTransportOff },
  { "On", kSendTransportOn }
};

void playbackTempoChanged() {
  normalizePlaybackSettings();
  markSequenceDirty();
  handlePlaybackSettingsChanged(false);
}

void playbackStepCountChanged() {
  normalizePlaybackSettings();
  markSequenceDirty();
  handlePlaybackSettingsChanged(false);
}

void playbackDirectionChanged() {
  normalizePlaybackSettings();
  markSequenceDirty();
  handlePlaybackSettingsChanged(true);
}

void tapPreviewChanged() {
  normalizePlaybackSettings();
  stopPreviewNotes();
  markOverlayDirty();
}

void playTypeChanged() {
  normalizePlaybackSettings();
  markSequenceDirty();
}

void monophonicModeChanged() {
  normalizePlaybackSettings();
  persistMonophonicModeToProfile();
}

void clockSourceChanged() {
  normalizePlaybackSettings();
  handlePlaybackSettingsChanged(false);
  persistClockSourceToProfile();
}

void sendClockChanged() {
  normalizePlaybackSettings();
  handleMidiSyncSendSettingsChanged();
}

void sendTransportChanged() {
  normalizePlaybackSettings();
  handleMidiSyncSendSettingsChanged();
}

void playbackTempoMenuCallback(GEMCallbackData /*callbackData*/) {
  playbackTempoChanged();
}

void playbackStepCountMenuCallback(GEMCallbackData /*callbackData*/) {
  playbackStepCountChanged();
}

void playbackDirectionMenuCallback(GEMCallbackData /*callbackData*/) {
  playbackDirectionChanged();
}

void tapPreviewMenuCallback(GEMCallbackData /*callbackData*/) {
  tapPreviewChanged();
  persistTapPreviewToProfile();
}

void playTypeMenuCallback(GEMCallbackData /*callbackData*/) {
  playTypeChanged();
}

void monophonicModeMenuCallback(GEMCallbackData /*callbackData*/) {
  monophonicModeChanged();
}

void clockSourceMenuCallback(GEMCallbackData /*callbackData*/) {
  clockSourceChanged();
}

void sendClockMenuCallback(GEMCallbackData /*callbackData*/) {
  sendClockChanged();
  persistSendClockToProfile();
}

void sendTransportMenuCallback(GEMCallbackData /*callbackData*/) {
  sendTransportChanged();
  persistSendTransportToProfile();
}

void previewPlaybackTempo(GEMPreviewCallbackData previewData) {
  playbackTempoMutable() = previewData.previewValByte;
  playbackTempoChanged();
}

void previewPlaybackStepCount(GEMPreviewCallbackData previewData) {
  activeStepCountMutable() = previewData.previewValByte;
  playbackStepCountChanged();
}

void previewPlaybackDirection(GEMPreviewCallbackData previewData) {
  playbackDirectionMutable() = previewData.previewValByte;
  playbackDirectionChanged();
}

void previewTapPreview(GEMPreviewCallbackData previewData) {
  tapPreviewMutable() = previewData.previewValByte;
  tapPreviewChanged();
}

void previewPlayType(GEMPreviewCallbackData previewData) {
  playTypeMutable() = previewData.previewValByte;
  playTypeChanged();
}

void previewMonophonicMode(GEMPreviewCallbackData previewData) {
  monophonicModeMutable() = previewData.previewValByte;
  normalizePlaybackSettings();
}

void previewClockSource(GEMPreviewCallbackData previewData) {
  clockSourceMutable() = previewData.previewValByte;
  normalizePlaybackSettings();
}

void previewSendClock(GEMPreviewCallbackData previewData) {
  sendClockMutable() = previewData.previewValByte;
  normalizePlaybackSettings();
}

void previewSendTransport(GEMPreviewCallbackData previewData) {
  sendTransportMutable() = previewData.previewValByte;
  normalizePlaybackSettings();
}

struct Data {
  explicit Data(GEMPage& page) : sequencerPage(page) {}

  GEMPage& sequencerPage;
  GEMPage playbackSettingsPage{"Playback Settings", sequencerPage};
  GEMPage midiSyncPage{"MIDI Sync", playbackSettingsPage};
  GEMSelect directionSelect = choiceMenu(directionOptions);
  GEMSelect tapPreviewSelect = choiceMenu(tapPreviewOptions);
  GEMSelect playTypeSelect = choiceMenu(playTypeOptions);
  GEMSelect monophonicSelect = choiceMenu(monophonicOptions);
  GEMSelect clockSourceSelect = choiceMenu(clockSourceOptions);
  GEMSelect sendClockSelect = choiceMenu(sendClockOptions);
  GEMSelect sendTransportSelect = choiceMenu(sendTransportOptions);
  GEMSpinner stepCountSpinner{stepCountBoundaries, GEM_LOOP};
  GEMSpinner tempoSpinner{tempoBoundaries, GEM_LOOP};
  GEMItem playbackSettingsLink{"Playback Settings", playbackSettingsPage};
  GEMItem midiSyncLink{"MIDI Sync", midiSyncPage};
  GEMItem stepCountItem{"Steps", activeStepCountMutable(), stepCountSpinner, playbackStepCountMenuCallback};
  GEMItem directionItem{"Direction", playbackDirectionMutable(), directionSelect, playbackDirectionMenuCallback};
  GEMItem tempoItem{"Tempo", playbackTempoMutable(), tempoSpinner, playbackTempoMenuCallback};
  GEMItem clockSourceItem{"Clock Source", clockSourceMutable(), clockSourceSelect, clockSourceMenuCallback};
  GEMItem sendClockItem{"Send Clock", sendClockMutable(), sendClockSelect, sendClockMenuCallback};
  GEMItem sendTransportItem{"Send Transport", sendTransportMutable(), sendTransportSelect, sendTransportMenuCallback};
  GEMItem tapPreviewItem{"Tap Preview", tapPreviewMutable(), tapPreviewSelect, tapPreviewMenuCallback};
  GEMItem playTypeItem{"Play Type", playTypeMutable(), playTypeSelect, playTypeMenuCallback};
  GEMItem playbackDividerItem{"----------"};
  GEMItem monophonicModeItem{"Monophonic", monophonicModeMutable(), monophonicSelect, monophonicModeMenuCallback};
};
Data* data = nullptr;

}  // namespace

bool allocatePlaybackMenu(GEMPage& sequencerMenuPage) { return allocate(data, sequencerMenuPage); }
void freePlaybackMenu() { release(data); }

void setupPlaybackSettingsMenu() {
  GEMPage& page = data->playbackSettingsPage;
  GEMPage& syncPage = data->midiSyncPage;
  GEMItem& steps = data->stepCountItem;
  GEMItem& direction = data->directionItem;
  GEMItem& tempo = data->tempoItem;
  GEMItem& clock = data->clockSourceItem;
  GEMItem& sendClock = data->sendClockItem;
  GEMItem& sendTransport = data->sendTransportItem;
  GEMItem& sync = data->midiSyncLink;
  GEMItem& output = data->playTypeItem;
  GEMItem& preview = data->tapPreviewItem;
  GEMItem& divider = data->playbackDividerItem;
  GEMItem& mono = data->monophonicModeItem;

  steps.setPreviewCallback(previewPlaybackStepCount);
  direction.setPreviewCallback(previewPlaybackDirection);
  tempo.setPreviewCallback(previewPlaybackTempo);
  clock.setPreviewCallback(previewClockSource);
  sendClock.setPreviewCallback(previewSendClock);
  sendTransport.setPreviewCallback(previewSendTransport);
  output.setPreviewCallback(previewPlayType);
  preview.setPreviewCallback(previewTapPreview);
  mono.setPreviewCallback(previewMonophonicMode);

  page.addMenuItem(steps);
  page.addMenuItem(direction);
  page.addMenuItem(tempo);
  page.addMenuItem(output);
  page.addMenuItem(sync);
  page.addMenuItem(preview);
  page.addMenuItem(divider);
  page.addMenuItem(mono);
  syncPage.addMenuItem(clock);
  syncPage.addMenuItem(sendClock);
  syncPage.addMenuItem(sendTransport);
  data->sequencerPage.addMenuItem(data->playbackSettingsLink);
}

}  // namespace sequencer
