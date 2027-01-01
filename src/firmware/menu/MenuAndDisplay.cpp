#include "../engine/AppHost.h"
#include "AppsMenu.h"
#include "../FirmwareModule.h"
#include "../app/DiagnosticsTiming.h"
#include "../app/PlatformCommon.h"
#include "../app/RuntimeDefaults.h"
#include "../app/SettingsApply.h"
#include "../app/Version.h"
#include "../hardware/ColorModes.h"
#include "../hardware/GridState.h"
#include "../hardware/LedRender.h"
#include "../hardware/LedTiming.h"
#include "../midi/MidiInput.h"
#include "../midi/MidiRouting.h"
#include "../midi/MidiTransport.h"
#include "../model/PitchAssignment.h"
#include "../storage/BuiltinGeometry.h"
#include "../storage/PresetSync.h"
#include "../storage/SettingBindings.h"
#include "../storage/Settings.h"
#include "../storage/StorageHealth.h"
#include "../storage/SynthPresetStorage.h"
#include "../storage/SynthWavetableStorage.h"
#include "../sequencer/SequencerLightSettings.h"
#include "../sequencer/SequencerMode.h"
#include "../sequencer/SequencerPlaybackSettings.h"
#include "../synth/SynthAudio.h"
#include "CommandWheelOverlay.h"
#include "DisplayRefreshPolicy.h"
#include "GeometryMenu.h"
#include "LauncherLabels.h"
#include "MenuAndDisplay.h"
#include "PlayedNotesOverlay.h"
#include "ProgramNames.h"
#include "Screens.h"
#include "SynthPresetMenu.h"
#include "SynthWavetableMenu.h"
#include "VirtualListMenu.h"

// @menu
/*
    This section of the code handles the
    dot matrix screen and, most importantly,
    the menu system display and controls.

    The following library is used: documentation
    is also available here.
      https://github.com/Spirik/GEM
  */
#define GEM_DISABLE_GLCD  // this line is needed to get the B&W display to work
/*
    The GEM menu library accepts initialization
    values to set the width of various components
    of the menu display, as below.
  */
#define MENU_ITEM_HEIGHT 10
#define MENU_PAGE_SCREEN_TOP_OFFSET 18
#define MENU_HEADER_DIVIDER_Y (MENU_PAGE_SCREEN_TOP_OFFSET - 3)
#define MENU_VALUES_LEFT_OFFSET 78
// Create menu object of class GEM_u8g2. Supply its constructor with reference to u8g2 object we created earlier
GEM_u8g2 menu(
  u8g2, GEM_POINTER_ROW, GEM_ITEMS_COUNT_AUTO,
  MENU_ITEM_HEIGHT, MENU_PAGE_SCREEN_TOP_OFFSET, MENU_VALUES_LEFT_OFFSET);
bool audioMenuItemInserted = false;
/*
    Create menu page object of class GEMPage.
    Menu page holds menu items (GEMItem) and represents menu level.
    Menu can have multiple menu pages (linked to each other) with multiple menu items each.

    GEMPage constructor creates each page with the associated label.
    GEMItem constructor can create many different sorts of menu items.
    The items here are navigation links.
    The first parameter is the item label.
    The second parameter is the destination page when that item is selected.
  */
GEMPage menuPageMain("HexBoard");
GEMPage menuPageTuning("Tuning", menuPageMain);
GEMItem menuGotoTuning(mainTuningMenuLabel, menuPageTuning);
GEMPage menuPageLayout("Layout", menuPageMain);
GEMItem menuGotoLayout(mainLayoutMenuLabel, menuPageLayout);
GEMPage menuPageScales("Scales", menuPageMain);
GEMItem menuGotoScales(mainScaleMenuLabel, menuPageScales);
GEMPage menuPageColors("Lights & Colors", menuPageMain);
GEMItem menuGotoColors("Lights & Colors", menuPageColors);
GEMPage menuPageSynth("Synth", menuPageMain);
GEMItem menuGotoSynth("Synth", menuPageSynth);
GEMPage menuPageSynthWavetableLoad("Wavetables", menuPageSynth);
GEMItem menuGotoSynthWavetableLoad(currentSynthWavetableMenuLabel, menuPageSynthWavetableLoad);
GEMPage menuPageSynthAmpEnv("Amp Env", menuPageSynth);
GEMItem menuGotoSynthAmpEnv("Amp Env", menuPageSynthAmpEnv);
GEMPage menuPageSynthLfo("LFO", menuPageSynth);
GEMItem menuGotoSynthLfo("LFO", menuPageSynthLfo);
GEMPage menuPageSynthFx1("FX Env 1", menuPageSynth);
GEMItem menuGotoSynthFx1("FX Env 1", menuPageSynthFx1);
GEMPage menuPageSynthFx2("FX Env 2", menuPageSynth);
GEMItem menuGotoSynthFx2("FX Env 2", menuPageSynthFx2);
GEMPage menuPageSynthPresetSave("Save Sound", menuPageSynth);
GEMItem menuGotoSynthPresetSave("Save Sound", menuPageSynthPresetSave);
GEMPage menuPageMainSynthPresetLoad("Sounds", menuPageMain);
GEMItem menuGotoMainSynthPresetLoad(mainSynthPresetMenuLabel, menuPageMainSynthPresetLoad);
GEMPage menuPageSynthPresetLoad("Sounds", menuPageSynth);
GEMItem menuGotoSynthPresetLoad(synthPresetMenuLabel, menuPageSynthPresetLoad);
GEMPage menuPageOptions("Settings", menuPageMain);
GEMItem menuGotoOptions("Settings", menuPageOptions);
// Opens a list, like the launchers above, without a page of its own.
GEMItem menuGotoApps("Apps", menuPageOptions);
GEMPage menuPageAdvanced("Advanced", menuPageOptions);
GEMItem menuGotoAdvanced("Advanced", menuPageAdvanced);
GEMPage menuPageStorageStatus("Storage Status", menuPageAdvanced);
GEMItem menuGotoStorageStatus("Storage Status", menuPageStorageStatus);
GEMPage menuPageSerialDebug("Serial Debug", menuPageAdvanced);
GEMItem menuGotoSerialDebug("Serial Debug", menuPageSerialDebug);
GEMPage menuPageProfiles("Profiles", menuPageMain);
GEMItem menuGotoProfiles("Profiles", menuPageProfiles);

// Menu items for the settings in SettingBindings.h. Their callbacks receive the
// setting's row, so no item needs a function of its own.
void saveSetting(GEMCallbackData callbackData) {
  const SettingBinding& setting = *static_cast<const SettingBinding*>(callbackData.valPointer);
  // Confirming a value without changing it schedules no save.
  if (setting.store()) {
    sendToLog("Menu: setting " + std::to_string(static_cast<int>(setting.key)) + " is now "
              + std::to_string(settingValue(setting.key)));
    markSettingsDirty();
  }
  setting.apply();
}

// Tries a value while the knob is turning, before it is confirmed.
void previewSetting(GEMPreviewCallbackData preview) {
  const SettingBinding& setting = *static_cast<const SettingBinding*>(preview.callbackData.valPointer);
  setting.setValue(setting.type == SettingBinding::Type::Int ? preview.previewValInt : preview.previewValByte);
  setting.apply();
}

// A menu item for a setting: choices is a GEMSelect or GEMSpinner.
template <SettingKey KEY, typename Choices>
GEMItem settingItem(const char* title, Choices& choices) {
  constexpr const SettingBinding* setting = findSettingBinding(KEY);
  static_assert(setting != nullptr, "Add this setting to SettingBindings.h");
  static_assert(setting->type != SettingBinding::Type::Bool, "An on/off setting takes no choices");
  void* row = const_cast<SettingBinding*>(setting);  // GEM passes it on without writing to it.
  if constexpr (setting->type == SettingBinding::Type::Int) {
    return GEMItem(title, *static_cast<int*>(setting->variable), choices, saveSetting, row);
  } else {
    return GEMItem(title, *static_cast<byte*>(setting->variable), choices, saveSetting, row);
  }
}

// A checkbox for an on/off setting.
template <SettingKey KEY>
GEMItem settingItem(const char* title) {
  constexpr const SettingBinding* setting = findSettingBinding(KEY);
  static_assert(setting != nullptr, "Add this setting to SettingBindings.h");
  static_assert(setting->type == SettingBinding::Type::Bool, "This setting needs a list of choices");
  return GEMItem(title, *static_cast<bool*>(setting->variable), saveSetting, const_cast<SettingBinding*>(setting));
}

/*
    We haven't written the code for some procedures,
    but the menu item needs to know the address
    of procedures it has to run when it's selected.
    So we forward-declare a placeholder for the
    procedure like this, so that the menu item
    can be built, and then later we will define
    this procedure in full.
  */
void changeTranspose();
/*
    These GEMItems are read-only display items.
    They do not change any variable or run any procedure.
  */
GEMItem menuItemVersion(HEXBOARD_FIRMWARE_LABEL);
SelectOptionByte optionByteHardware[] = {
  { "V1.1", HARDWARE_UNKNOWN }, { "V1.1", HARDWARE_V1_1 }, { "V1.2", HARDWARE_V1_2 }
};
GEMSelect selectHardware(sizeof(optionByteHardware) / sizeof(SelectOptionByte), optionByteHardware);
GEMItem menuItemHardware("Hardware", Hardware_Version, selectHardware, GEM_READONLY);
/*
    These GEMItems runs a given procedure when you select them.
    We must declare or define that procedure first.
  */
GEMItem menuItemUSBBootloader("Update Firmware", rebootToBootloader);

void updateSerialDebugMenuVisibility();
void serialDebugRuntimeChanged(GEMCallbackData callbackData);

void resetDefaultsMenuCallback() {
  applyFactoryDefaultsToSettings();
  flashSafeSave();
  syncSettingsToRuntime();
  settingsDirty = false;
  sendToLog("Factory defaults loaded from menu.");
}

GEMItem menuItemResetDefaults("Reset Defaults", resetDefaultsMenuCallback);

void saveProfileMenu(GEMCallbackData callbackData) {
  saveProfileToSlot(callbackData.valByte);
}

void loadProfileMenu(GEMCallbackData callbackData) {
  setActiveProfile(callbackData.valByte);
  menuHome();
}



template <typename T, size_t Capacity>
class StaticObjectPool {
public:
  template <typename... Args>
  T& construct(size_t index, Args&&... args) {
    return *new (&storage_[index]) T(std::forward<Args>(args)...);
  }

private:
  alignas(T) unsigned char storage_[Capacity][sizeof(T)] = {};
};

StaticObjectPool<GEMItem, PROFILE_COUNT> loadProfileItemPool;
StaticObjectPool<GEMItem, PROFILE_COUNT> saveProfileItemPool;
StaticObjectPool<GEMItem, 1> storageSummaryItemPool;
StaticObjectPool<GEMItem, STORAGE_HEALTH_MAX_ISSUES> storagePathItemPool;
StaticObjectPool<GEMItem, STORAGE_HEALTH_MAX_ISSUES> storageReasonItemPool;
GEMItem* menuItemSaveProfile[PROFILE_COUNT];
GEMItem* menuItemLoadProfile[PROFILE_COUNT];
GEMItem* menuItemStorageSummary = nullptr;
GEMItem* menuItemStorageIssuePath[STORAGE_HEALTH_MAX_ISSUES] = {};
GEMItem* menuItemStorageIssueReason[STORAGE_HEALTH_MAX_ISSUES] = {};
char storageStatusPathLabels[STORAGE_HEALTH_MAX_ISSUES][20] = {};
char storageStatusReasonLabels[STORAGE_HEALTH_MAX_ISSUES][20] = {};
char saveProfileLabels[PROFILE_COUNT][24];
char loadProfileLabels[PROFILE_COUNT][24];

// Persistent menu items bind a runtime value, choices, and save callback.
SelectOptionByte optionByteMPEpitchBend[] = { { "   1", 1 }, { "   2", 2 }, { "   12", 12 }, { "   24", 24 }, { "   48", 48 }, { "   96", 96 } };
GEMSelect selectMPEpitchBend(sizeof(optionByteMPEpitchBend) / sizeof(SelectOptionByte), optionByteMPEpitchBend);
GEMItem menuItemMPEpitchBend = settingItem<SettingKey::MPEpitchBend>("MPE Bend", selectMPEpitchBend);

SelectOptionByte optionByteYesOrNo[] = { { "No", 0 }, { "Yes", 1 } };
GEMSelect selectYesOrNo(sizeof(optionByteYesOrNo) / sizeof(SelectOptionByte), optionByteYesOrNo);
GEMItem menuItemShiftColor = settingItem<SettingKey::PaletteCenterOnKey>("ColorByKey");

GEMItem menuItemWheelAlt = settingItem<SettingKey::WheelAltMode>("Alt Wheel?", selectYesOrNo);

GEMItem menuItemAutoSave = settingItem<SettingKey::AutoSave>("Auto-Save");

// The persisted option reverses the detected hardware's normal direction.
// The decoder consumes the resulting effective direction.
bool rotaryInvert = false;
bool commandEncoder = settingEnabled(SettingKey::CommandEncoder);
bool rotaryInvertPreference = settingEnabled(SettingKey::RotaryInvert);

void updateEffectiveRotaryInvert() {
  rotaryInvert = hardwareDefaultRotaryInvert() != rotaryInvertPreference;
}

GEMItem menuItemRotary = settingItem<SettingKey::RotaryInvert>("Invert Encoder");

GEMItem menuItemCommandEncoder = settingItem<SettingKey::CommandEncoder>("Button Encoder");

GEMItem menuItemSerialDebugEnabled("Enabled", serialDebugEnabled, serialDebugRuntimeChanged, static_cast<void*>(nullptr));
GEMItem menuItemSerialDebugGeneral("General Log", serialDebugGeneralMessages, serialDebugRuntimeChanged, static_cast<void*>(nullptr));
GEMItem menuItemSerialDebugHeap("Min Heap", serialDebugHeapMessages, serialDebugRuntimeChanged, static_cast<void*>(nullptr));
GEMItem menuItemSerialDebugAudio("Audio Stats", serialDebugAudioMessages, serialDebugRuntimeChanged, static_cast<void*>(nullptr));

void updateSerialDebugMenuVisibility() {
  bool showOptions = serialDebugEnabled;
  menuItemSerialDebugGeneral.hide(!showOptions);
  menuItemSerialDebugHeap.hide(!showOptions);
  menuItemSerialDebugAudio.hide(!showOptions);
}

void serialDebugRuntimeChanged(GEMCallbackData /*callbackData*/) {
  if (serialDebugEnabled) {
    resetSerialDebugMinFreeHeap();
    resetSerialDebugAudioStats();
  }
  updateSerialDebugRuntime();
  updateSerialDebugMenuVisibility();
  dismissCommandWheelOverlay();
  menu.drawMenu();
}

SelectOptionByte optionByteNoteDisplayMode[] = {
  { "Off", NOTE_DISPLAY_OFF },
  { "Label", NOTE_DISPLAY_LABEL },
  { "Number", NOTE_DISPLAY_NUMBER },
  { "MIDI", NOTE_DISPLAY_MIDI }
};
GEMSelect selectNoteDisplayMode(sizeof(optionByteNoteDisplayMode) / sizeof(SelectOptionByte), optionByteNoteDisplayMode);
GEMItem menuItemDisplayPlayedNotes = settingItem<SettingKey::DisplayPlayedNotes>("DisplayNotes", selectNoteDisplayMode);

GEMItem menuItemBootAnimation = settingItem<SettingKey::BootAnimationEnabled>("Boot Anim");

SelectOptionByte optionByteHeadphoneVolumeCap[] = {
  { "25%", 32 },
  { "30%", 38 },
  { "35%", 44 },
  { "40%", 51 },
  { "45%", 57 },
  { "50%", 64 },
  { "55%", 70 },
  { "60%", 76 },
  { "65%", 83 },
  { "70%", 89 },
  { "75%", 95 },
  { "80%", 102 },
  { "85%", 108 },
  { "90%", 114 },
  { "95%", 121 },
  { "100%", HEADPHONE_VOLUME_CAP_FULL }
};
GEMSelect selectHeadphoneVolumeCap(sizeof(optionByteHeadphoneVolumeCap) / sizeof(SelectOptionByte), optionByteHeadphoneVolumeCap);
byte activeSynthOutputVolumeCap = HEADPHONE_VOLUME_CAP_FULL;

byte normalizeSynthOutputVolumeCap(byte value) {
  return value > HEADPHONE_VOLUME_CAP_FULL ? HEADPHONE_VOLUME_CAP_FULL : value;
}

SettingKey activeSynthOutputVolumeSettingKey() {
  return runtimeAudioDestination(synthBuzzerEnabled) == AUDIO_AJACK
           ? SettingKey::HeadphoneVolumeCap
           : SettingKey::PiezoVolumeCap;
}

void syncActiveSynthOutputVolumeMenuValue() {
  activeSynthOutputVolumeCap = activeSynthOutputVolumeSettingKey() == SettingKey::PiezoVolumeCap
                                 ? piezoVolumeCap
                                 : headphoneVolumeCap;
}

void applyActiveSynthOutputVolume(byte value) {
  value = normalizeSynthOutputVolumeCap(value);
  activeSynthOutputVolumeCap = value;
  if (activeSynthOutputVolumeSettingKey() == SettingKey::PiezoVolumeCap) {
    setPiezoVolumeCap(value);
  } else {
    setHeadphoneVolumeCap(value);
  }
}

void saveSynthOutputVolumeMenu(GEMCallbackData /*callbackData*/) {
  applyActiveSynthOutputVolume(activeSynthOutputVolumeCap);
  settings[static_cast<uint8_t>(activeSynthOutputVolumeSettingKey())] = activeSynthOutputVolumeCap;
  markSettingsDirty();
}

GEMItem menuItemSynthOutputVolume("Volume", activeSynthOutputVolumeCap, selectHeadphoneVolumeCap, saveSynthOutputVolumeMenu);
void previewSynthOutputVolume(GEMPreviewCallbackData previewData) {
  applyActiveSynthOutputVolume(previewData.previewValByte);
}

SelectOptionByte optionByteLedTest[] = {
  { "Off", LED_TEST_OFF },
  { "Red", LED_TEST_RED },
  { "Green", LED_TEST_GREEN },
  { "Blue", LED_TEST_BLUE },
  { "White", LED_TEST_WHITE }
};
GEMSelect selectLedTest(sizeof(optionByteLedTest) / sizeof(SelectOptionByte), optionByteLedTest);
void restoreLedTestFrame() {
  ledTestMode = LED_TEST_OFF;
  lightUpLEDs();
}
void ledTestMenuCallback(GEMCallbackData /*callbackData*/) {
  restoreLedTestFrame();
}
GEMItem menuItemLedTest("LED Test", ledTestMode, selectLedTest, ledTestMenuCallback);
void previewLedTest(GEMPreviewCallbackData previewData) {
  ledTestMode = (previewData.previewSelectNum < 0) ? LED_TEST_OFF : previewData.previewValByte;
  lightUpLEDs();
}

void updateLedDitherMenuVisibility();
GEMItem menuItemColorDithering = settingItem<SettingKey::ColorDithering>("Color Dither");

void saveLedFramePeriod(GEMCallbackData /*callbackData*/) {
  ledFramePeriodMicros = normalizeLedFramePeriod(ledFramePeriodMicros);
  storeLedFramePeriodInSettings(ledFramePeriodMicros);
  markSettingsDirty();
}
GEMSpinner spinnerLedFrameCoarse(
  GEMSpinnerBoundariesInt{LED_FRAME_PERIOD_COARSE_STEP_US, LED_FRAME_PERIOD_MIN_US, LED_FRAME_PERIOD_MAX_US});
GEMSpinner spinnerLedFrameFine(
  GEMSpinnerBoundariesInt{LED_FRAME_PERIOD_STEP_US, LED_FRAME_PERIOD_MIN_US, LED_FRAME_PERIOD_MAX_US});
GEMItem menuItemLedFrameCoarse("Frame Coarse us", ledFramePeriodMicros, spinnerLedFrameCoarse, saveLedFramePeriod);
GEMItem menuItemLedFrameFine("Frame Fine us", ledFramePeriodMicros, spinnerLedFrameFine, saveLedFramePeriod);
void previewLedFramePeriod(GEMPreviewCallbackData previewData) {
  ledFramePeriodMicros = normalizeLedFramePeriod(previewData.previewValInt);
  lightUpLEDs();
}
void updateLedDitherMenuVisibility() {
  byte index = menuPageAdvanced.getCurrentMenuItemIndex();
  menuItemLedFrameCoarse.hide(!colorDithering);
  menuItemLedFrameFine.hide(!colorDithering);
  byte count = menuPageAdvanced.getItemsCount();
  if (count > 0) menuPageAdvanced.setCurrentMenuItemIndex(std::min(index, static_cast<byte>(count - 1)));
}

SelectOptionByte optionByteWheelType[] = { { "Springy", 0 }, { "Sticky", 1 } };
GEMSelect selectWheelType(sizeof(optionByteWheelType) / sizeof(SelectOptionByte), optionByteWheelType);
GEMItem menuItemPBBehave = settingItem<SettingKey::PBSticky>("Pitch Bend", selectWheelType);

GEMItem menuItemModBehave = settingItem<SettingKey::ModSticky>("Mod Wheel", selectWheelType);

SelectOptionByte optionBytePlayback[] = {
  { "Off", SYNTH_OFF },
  { "MonoRtg", SYNTH_MONO_RETRIGGER },
  { "MonoLeg", SYNTH_MONO_LEGATO },
  { "MonoArp", SYNTH_ARPEGGIO },
  { "PolyArp", SYNTH_POLY_ARPEGGIO },
  { "Poly", SYNTH_POLY }
};
GEMSelect selectPlayback(sizeof(optionBytePlayback) / sizeof(SelectOptionByte), optionBytePlayback);
GEMItem menuItemPlayback = settingItem<SettingKey::PlaybackMode>("Synth Mode", selectPlayback);

void audioDestinationChanged() {
  syncAudioDestinationToRuntime();
  syncActiveSynthOutputVolumeMenuValue();
}
GEMItem menuItemAudioD = settingItem<SettingKey::AudioDestination>("Buzzer");
// The same toggle on the main menu, below Sound, on every hardware version.
// On V1.1, where the piezo is the only output, off silences the onboard synth.
GEMItem menuItemMainAudioD = settingItem<SettingKey::AudioDestination>("Buzzer");

void installHardwareSpecificMenuItems() {
  if (Hardware_Version == HARDWARE_V1_2) {
    if (!audioMenuItemInserted) {
      menuPageSynth.addMenuItem(menuItemAudioD, 2);
      audioMenuItemInserted = true;
    }
  }
}

////////////////////////////////////////////////////////////////

const GEMSpinnerBoundariesByte spinnerBoundariesBPM = { 1, 255, 1 };
GEMSpinner spinnerSynthBPM(spinnerBoundariesBPM, GEM_LOOP);

///////////////////////////////////////////////////////////////////

GEMSelect selectRolandMT32(sizeof(optionByteRolandMT32) / sizeof(SelectOptionByte), optionByteRolandMT32);
GEMItem menuItemRolandMT32 = settingItem<SettingKey::ProgramChange>("RolandMT32", selectRolandMT32);

GEMSelect selectGeneralMidi(sizeof(optionByteGeneralMidi) / sizeof(SelectOptionByte), optionByteGeneralMidi);
GEMItem menuItemGeneralMidi = settingItem<SettingKey::ProgramChange>("GeneralMidi", selectGeneralMidi);


// Transpose spinner: generated programmatically instead of 255 hardcoded entries
constexpr uint16_t TRANSPOSE_COUNT = 255;
static char transposeLabels[TRANSPOSE_COUNT][5];
static SelectOptionInt optionIntTransposeSteps[TRANSPOSE_COUNT];
void initTransposeOptions() {
  for (int i = 0; i < TRANSPOSE_COUNT; ++i) {
    int val = i - 127;  // -127 to +127
    if (val == 0) {
      memcpy(transposeLabels[i], "+/-0", 5);
    } else if (val < -99) {
      snprintf(transposeLabels[i], 5, "%d", val);
    } else if (val < 0) {
      snprintf(transposeLabels[i], 5, "-%*d", 3, -val);
    } else if (val < 100) {
      snprintf(transposeLabels[i], 5, "+%*d", 3, val);
    } else {
      snprintf(transposeLabels[i], 5, "+%d", val);
    }
    optionIntTransposeSteps[i] = { transposeLabels[i], val };
  }
}
GEMSelect selectTransposeSteps(255, optionIntTransposeSteps);
GEMItem menuItemTransposeSteps("Transpose", transposeSteps, selectTransposeSteps, changeTranspose);
void previewTranspose(GEMPreviewCallbackData previewData) {
  transposeSteps = previewData.previewValInt;
  current.transpose = transposeSteps;
  assignPitches();
  applyScale();
  updateSynthWithNewFreqs();
}

//////////////////////////////////////////////////////////////////////////////////////////////////////
// MIDI Channel selection
SelectOptionByte optionByteMIDIChannel[] = { { "   1", 1 }, { "   2", 2 }, { "   3", 3 }, { "   4", 4 }, { "   5", 5 }, { "   6", 6 }, { "   7", 7 }, { "   8", 8 }, { "   9", 9 }, { "   10", 10 }, { "   11", 11 }, { "   12", 12 }, { "   13", 13 }, { "   14", 14 }, { "   15", 15 }, { "   16", 16 } };
GEMSelect selectMIDIchannel(16, optionByteMIDIChannel);
GEMItem menuItemSelectMIDIChannel = settingItem<SettingKey::DefaultMIDIChannel>("MIDI Channel", selectMIDIchannel);

SelectOptionByte optionByteMPELowChannel[] = {
  { "   2", 2 }, { "   3", 3 }, { "   4", 4 }, { "   5", 5 }, { "   6", 6 },
  { "   7", 7 }, { "   8", 8 }, { "   9", 9 }, { "   10", 10 }, { "   11", 11 },
  { "   12", 12 }, { "   13", 13 }, { "   14", 14 }, { "   15", 15 }, { "   16", 16 }
};
GEMSelect selectMPELowChannel(sizeof(optionByteMPELowChannel) / sizeof(SelectOptionByte), optionByteMPELowChannel);
GEMItem menuItemSelectMPELowChannel = settingItem<SettingKey::MPELowestChannel>("MPE Low Ch", selectMPELowChannel);

SelectOptionByte optionByteMPEHighChannel[] = {
  { "   2", 2 }, { "   3", 3 }, { "   4", 4 }, { "   5", 5 }, { "   6", 6 },
  { "   7", 7 }, { "   8", 8 }, { "   9", 9 }, { "   10", 10 }, { "   11", 11 },
  { "   12", 12 }, { "   13", 13 }, { "   14", 14 }, { "   15", 15 }, { "   16", 16 }
};
GEMSelect selectMPEHighChannel(sizeof(optionByteMPEHighChannel) / sizeof(SelectOptionByte), optionByteMPEHighChannel);
GEMItem menuItemSelectMPEHighChannel = settingItem<SettingKey::MPEHighestChannel>("MPE High Ch", selectMPEHighChannel);

GEMItem menuItemToggleMPELowPriority = settingItem<SettingKey::MPELowPriority>("MPE Low Priority");

// MIDI force MPE option toggle
SelectOptionByte optionByteMPEMode[] = {
  { "Auto", MPE_MODE_AUTO },
  { "Disable", MPE_MODE_DISABLE },
  { "Force", MPE_MODE_FORCE }
};
GEMSelect selectMPEMode(sizeof(optionByteMPEMode) / sizeof(SelectOptionByte), optionByteMPEMode);
GEMItem menuItemSelectMPEMode = settingItem<SettingKey::MPEMode>("MPE Mode", selectMPEMode);

// Toggle additional MPE messages (CC74 + Channel Pressure)
GEMItem menuItemToggleExtraMPE = settingItem<SettingKey::ExtraMPE>("Extra MPE");

// MIDI Channel selection
const GEMSpinnerBoundariesByte spinnerBoundariesCC74Value = { 1, 0, 127 };
GEMSpinner spinnerCC74Value(spinnerBoundariesCC74Value, GEM_LOOP);
GEMItem menuItemSelectCC74value = settingItem<SettingKey::CC74Value>("CC 74 Value", spinnerCC74Value);


// One line in the menu for each of ColorModes.cpp.
SelectOptionByte* colorModeOptions() {
  static SelectOptionByte options[COLOR_MODE_COUNT];
  for (size_t i = 0; i < COLOR_MODE_COUNT; ++i) {
    options[i] = { COLOR_MODES[i].name, COLOR_MODES[i].mode };
  }
  return options;
}
GEMSelect selectColor(COLOR_MODE_COUNT, colorModeOptions());
GEMItem menuItemColor = settingItem<SettingKey::ColorMode>("Color Mode", selectColor);


SelectOptionByte optionByteAnimate[] = {
  { "Off", ANIMATE_NONE },
  { "Button", ANIMATE_BUTTON },
  { "Octave", ANIMATE_OCTAVE },
  { "By Note", ANIMATE_BY_NOTE },
  { "Star", ANIMATE_STAR },
  { "Splash", ANIMATE_SPLASH },
  { "Orbit", ANIMATE_ORBIT },
  { "Beams", ANIMATE_BEAMS },
  { "rSplash", ANIMATE_SPLASH_REVERSE },
  { "rStar", ANIMATE_STAR_REVERSE },
  { "MIDI In", ANIMATE_MIDI_IN }
};
GEMSelect selectAnimate(sizeof(optionByteAnimate) / sizeof(SelectOptionByte), optionByteAnimate);
GEMItem menuItemAnimate = settingItem<SettingKey::AnimationType>("Animation", selectAnimate);

SelectOptionByte optionByteRestLedLevel[] = {
  { "Off", 0 },
  { "Faint", 60 },
  { "Dim", 100 },
  { "Low", 160 },
  { "Normal", 255 }
};
GEMSelect selectRestLedLevel(sizeof(optionByteRestLedLevel) / sizeof(SelectOptionByte), optionByteRestLedLevel);
GEMItem menuItemRestLedLevel = settingItem<SettingKey::RestLedBrightness>("Rest Bright", selectRestLedLevel);

SelectOptionByte optionByteDimLedLevel[] = {
  { "Off", 0 },
  { "Faint", 100 },
  { "Dim", 150 },
  { "Low", 200 },
  { "Normal", 255 }
};
GEMSelect selectDimLedLevel(sizeof(optionByteDimLedLevel) / sizeof(SelectOptionByte), optionByteDimLedLevel);
GEMItem menuItemDimLedLevel = settingItem<SettingKey::DimLedBrightness>("Dim Bright", selectDimLedLevel);

SelectOptionByte optionByteBright[] = { { "Off", BRIGHT_OFF }, { "Faint", BRIGHT_FAINTER }, { "Extra Dim", BRIGHT_EXTRA_DIM }, { "Dimmer", BRIGHT_DIMMER }, { "Dim", BRIGHT_DIM }, { "Low", BRIGHT_LOW }, { "Normal", BRIGHT_MID }, { "High", BRIGHT_HIGH }, { "THE SUN", BRIGHT_MAX } };
GEMSelect selectBright(sizeof(optionByteBright) / sizeof(SelectOptionByte), optionByteBright);
GEMItem menuItemBright = settingItem<SettingKey::GlobalBrightness>("Brightness", selectBright);

SelectOptionByte optionByteLedCurrentLimit[] = {
  { "250 mA", LED_CURRENT_LIMIT_250MA },
  { "500 mA", LED_CURRENT_LIMIT_500MA },
  { "750 mA", LED_CURRENT_LIMIT_750MA },
  { "1.0 A", LED_CURRENT_LIMIT_1000MA },
  { "1.5 A", LED_CURRENT_LIMIT_1500MA },
  { "2.0 A", LED_CURRENT_LIMIT_2000MA },
  { "3.0 A", LED_CURRENT_LIMIT_3000MA },
  { "Off", LED_CURRENT_LIMIT_OFF }
};
GEMSelect selectLedCurrentLimit(sizeof(optionByteLedCurrentLimit) / sizeof(SelectOptionByte), optionByteLedCurrentLimit);
GEMItem menuItemLedCurrentLimit = settingItem<SettingKey::LedCurrentLimitMode>("LED Limit", selectLedCurrentLimit);

SelectOptionByte optionByteWavetablePosition[] = {
  { "1", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[0] },
  { "2", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[1] },
  { "3", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[2] },
  { "4", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[3] },
  { "5", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[4] },
  { "6", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[5] },
  { "7", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[6] },
  { "8", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[7] },
  { "9", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[8] },
  { "10", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[9] },
  { "11", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[10] },
  { "12", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[11] },
  { "13", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[12] },
  { "14", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[13] },
  { "15", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[14] },
  { "16", SYNTH_WAVETABLE_FRAME_POSITION_AMOUNTS[15] }
};
GEMSelect selectWavetablePosition(sizeof(optionByteWavetablePosition) / sizeof(SelectOptionByte), optionByteWavetablePosition);
GEMItem menuItemSynthWavetablePosition = settingItem<SettingKey::SynthWavetablePosition>("WT Pos", selectWavetablePosition);

SelectOptionByte optionByteSynthDrive[] = {
  { "Off", SYNTH_DRIVE_OFF },
  { "Warm", SYNTH_DRIVE_WARM },
  { "Edge", SYNTH_DRIVE_EDGE },
  { "Dirty", SYNTH_DRIVE_DIRTY }
};
GEMSelect selectSynthDrive(sizeof(optionByteSynthDrive) / sizeof(SelectOptionByte), optionByteSynthDrive);
GEMItem menuItemSynthDrive = settingItem<SettingKey::SynthDrive>("Drive", selectSynthDrive);

SelectOptionByte optionByteSynthModTarget[] = {
  { "Off", SYNTH_MOD_TARGET_OFF },
  { "Vibrato", SYNTH_MOD_TARGET_VIBRATO },
  { "Pitch", SYNTH_MOD_TARGET_PITCH },
  { "WT Pos", SYNTH_MOD_TARGET_WAVETABLE_POSITION },
  { "FoldWrp", SYNTH_MOD_TARGET_FOLD_WARP },
  { "DutyWrp", SYNTH_MOD_TARGET_DUTY_WARP },
  { "PolyWrp", SYNTH_MOD_TARGET_POLY_WARP }
};
GEMSelect selectSynthModTarget(sizeof(optionByteSynthModTarget) / sizeof(SelectOptionByte), optionByteSynthModTarget);
SelectOptionByte optionByteSynthWheelTarget[] = {
  { "Off", SYNTH_MOD_TARGET_OFF },
  { "Vibrato", SYNTH_MOD_TARGET_VIBRATO },
  { "Pitch", SYNTH_MOD_TARGET_PITCH },
  { "WT Pos", SYNTH_MOD_TARGET_WAVETABLE_POSITION },
  { "FoldWrp", SYNTH_MOD_TARGET_FOLD_WARP },
  { "DutyWrp", SYNTH_MOD_TARGET_DUTY_WARP },
  { "PolyWrp", SYNTH_MOD_TARGET_POLY_WARP },
  { "Amp Atk", SYNTH_MOD_TARGET_AMP_ATTACK },
  { "Amp Hold", SYNTH_MOD_TARGET_AMP_HOLD },
  { "Amp Dec", SYNTH_MOD_TARGET_AMP_DECAY },
  { "Amp Sus", SYNTH_MOD_TARGET_AMP_SUSTAIN },
  { "Amp Rel", SYNTH_MOD_TARGET_AMP_RELEASE }
};
GEMSelect selectSynthWheelTarget(sizeof(optionByteSynthWheelTarget) / sizeof(SelectOptionByte), optionByteSynthWheelTarget);
GEMItem menuItemSynthModTarget = settingItem<SettingKey::SynthModTarget>("Wheel FX", selectSynthWheelTarget);

SelectOptionByte optionByteSynthModAmount[] = {
  { "-100%", 254 },
  { "-91%", 243 },
  { "-83%", 233 },
  { "-75%", 222 },
  { "-67%", 212 },
  { "-58%", 201 },
  { "-50%", 191 },
  { "-42%", 180 },
  { "-33%", 169 },
  { "-25%", 159 },
  { "-17%", 148 },
  { "-10%", 140 },
  { "-5%", 133 },
  { "Off", 0 },
  { "5%", 6 },
  { "10%", 13 },
  { "17%", 21 },
  { "25%", 32 },
  { "33%", 42 },
  { "42%", 53 },
  { "50%", 64 },
  { "58%", 74 },
  { "67%", 85 },
  { "75%", 95 },
  { "83%", 106 },
  { "92%", 116 },
  { "100%", SYNTH_MOD_AMOUNT_FULL }
};
GEMSelect selectSynthModAmount(sizeof(optionByteSynthModAmount) / sizeof(SelectOptionByte), optionByteSynthModAmount);
GEMItem menuItemSynthModAmount = settingItem<SettingKey::SynthModAmount>("Wheel Amt", selectSynthModAmount);

SelectOptionByte optionByteSynthVibratoSpeed[] = {
  { "1 Hz", 0 },
  { "2 Hz", 1 },
  { "3 Hz", 2 },
  { "4 Hz", 3 },
  { "5 Hz", 4 },
  { "6 Hz", 5 },
  { "7 Hz", 6 },
  { "8 Hz", 7 },
  { "9 Hz", 8 },
  { "10 Hz", 9 },
  { "11 Hz", 10 },
  { "12 Hz", 11 },
  { "Noise", SYNTH_VIBRATO_SPEED_NOISE }
};
GEMSelect selectSynthVibratoSpeed(sizeof(optionByteSynthVibratoSpeed) / sizeof(SelectOptionByte), optionByteSynthVibratoSpeed);
GEMItem menuItemSynthVibratoSpeed = settingItem<SettingKey::SynthVibratoSpeed>("Vib Speed", selectSynthVibratoSpeed);

SelectOptionByte optionByteSynthLfoWave[] = {
  { "Sine", SYNTH_LFO_WAVE_SINE },
  { "Triangl", SYNTH_LFO_WAVE_TRIANGLE },
  { "Saw", SYNTH_LFO_WAVE_SAW },
  { "Square", SYNTH_LFO_WAVE_SQUARE },
  { "Noise", SYNTH_LFO_WAVE_NOISE },
  { "Smooth", SYNTH_LFO_WAVE_SMOOTH_NOISE }
};
GEMSelect selectSynthLfoWave(sizeof(optionByteSynthLfoWave) / sizeof(SelectOptionByte), optionByteSynthLfoWave);

SelectOptionByte optionByteSynthLfoSpeed[] = {
  { "0.05Hz", 0 },
  { "0.1Hz", 1 },
  { "0.2Hz", 2 },
  { "0.33Hz", 3 },
  { "0.5Hz", 4 },
  { "0.75Hz", 5 },
  { "1 Hz", 6 },
  { "1.25Hz", 7 },
  { "1.5Hz", 8 },
  { "2 Hz", 9 },
  { "2.5Hz", 10 },
  { "3 Hz", 11 },
  { "4 Hz", 12 },
  { "5 Hz", 13 },
  { "6 Hz", 14 },
  { "8 Hz", 15 },
  { "10 Hz", 16 },
  { "12 Hz", 17 },
  { "16 Hz", 18 },
  { "20 Hz", 19 }
};
GEMSelect selectSynthLfoSpeed(sizeof(optionByteSynthLfoSpeed) / sizeof(SelectOptionByte), optionByteSynthLfoSpeed);

GEMItem menuItemSynthLfoTarget = settingItem<SettingKey::SynthLfoTarget>("Target", selectSynthModTarget);
GEMItem menuItemSynthLfoWave = settingItem<SettingKey::SynthLfoWave>("Wave", selectSynthLfoWave);
GEMItem menuItemSynthLfoSpeed = settingItem<SettingKey::SynthLfoSpeed>("Speed", selectSynthLfoSpeed);

GEMItem menuItemSynthBPM = settingItem<SettingKey::SynthBPM>("Tempo", spinnerSynthBPM);

SelectOptionByte optionByteMetronomeMode[] = {
  { "Off", METRONOME_MODE_OFF },
  { "Beep", METRONOME_MODE_BEEP },
  { "Bright", METRONOME_MODE_BRIGHTNESS },
  { "Side Btns", METRONOME_MODE_SIDE_BUTTONS }
};
GEMSelect selectMetronomeMode(sizeof(optionByteMetronomeMode) / sizeof(SelectOptionByte), optionByteMetronomeMode);
GEMItem menuItemMetronomeMode = settingItem<SettingKey::MetronomeMode>("Metronome", selectMetronomeMode);

SelectOptionByte optionByteMetronomeSignature[] = {
  { "4/4", 0 },
  { "3/4", 1 },
  { "2/4", 2 },
  { "6/8", 3 },
  { "5/4", 4 },
  { "7/8", 5 },
  { "12/8", 6 }
};
GEMSelect selectMetronomeSignature(sizeof(optionByteMetronomeSignature) / sizeof(SelectOptionByte), optionByteMetronomeSignature);
GEMItem menuItemMetronomeSignature = settingItem<SettingKey::MetronomeSignature>("Time Sig", selectMetronomeSignature);

SelectOptionByte optionByteArpSpeed[] = {
  { "1/2", 2 },
  { "1/3", 3 },
  { "1/4", 4 },
  { "1/6", 6 },
  { "1/8", 8 },
  { "1/12", 12 },
  { "1/16", 16 },
  { "1/24", 24 },
  { "1/32", 32 }
};
GEMSelect selectArpSpeed(sizeof(optionByteArpSpeed) / sizeof(SelectOptionByte), optionByteArpSpeed);
GEMItem menuItemArpSpeed = settingItem<SettingKey::ArpeggiatorDivision>("Arp Speed", selectArpSpeed);

GEMSpinner spinnerArpNoteLength(GEMSpinnerBoundariesByte{1, 1, 100});
GEMItem menuItemArpNoteLength = settingItem<SettingKey::ArpeggiatorNoteLength>("Arp Length %", spinnerArpNoteLength);

SelectOptionByte optionByteArpDirection[] = {
  { "Up", ARP_DIRECTION_UP },
  { "Down", ARP_DIRECTION_DOWN },
  { "Played", ARP_DIRECTION_ORDER_PLAYED },
  { "RevPlay", ARP_DIRECTION_REVERSE_PLAYED },
  { "UpDown", ARP_DIRECTION_UP_DOWN },
  { "DownUp", ARP_DIRECTION_DOWN_UP },
  { "Random", ARP_DIRECTION_RANDOM }
};
GEMSelect selectArpDirection(sizeof(optionByteArpDirection) / sizeof(SelectOptionByte), optionByteArpDirection);
GEMItem menuItemArpDirection = settingItem<SettingKey::ArpeggiatorDirection>("Arp Dir", selectArpDirection);

SelectOptionByte optionByteEnvelopeTimes[] = {
  { "0 ms", 0 },
  { "3 ms", 20 },
  { "5 ms", 1 },
  { "10 ms", 2 },
  { "15 ms", 3 },
  { "20 ms", 4 },
  { "30 ms", 5 },
  { "50 ms", 6 },
  { "75 ms", 7 },
  { "100 ms", 8 },
  { "150 ms", 9 },
  { "200 ms", 10 },
  { "300 ms", 11 },
  { "500 ms", 12 },
  { "750 ms", 13 },
  { "1 s", 14 },
  { "1.5 s", 15 },
  { "2 s", 16 },
  { "2.5 s", 17 },
  { "3 s", 18 },
  { "4 s", 19 }
};
SelectOptionByte optionByteSustain[] = {
  { "0%", 0 },
  { "10%", 13 },
  { "25%", 32 },
  { "50%", 64 },
  { "75%", 96 },
  { "100%", 127 }
};

GEMSelect selectEnvelopeAttack(sizeof(optionByteEnvelopeTimes) / sizeof(SelectOptionByte), optionByteEnvelopeTimes);
GEMSelect selectEnvelopeHold(sizeof(optionByteEnvelopeTimes) / sizeof(SelectOptionByte), optionByteEnvelopeTimes);
GEMSelect selectEnvelopeDecay(sizeof(optionByteEnvelopeTimes) / sizeof(SelectOptionByte), optionByteEnvelopeTimes);
GEMSelect selectEnvelopeRelease(sizeof(optionByteEnvelopeTimes) / sizeof(SelectOptionByte), optionByteEnvelopeTimes);
SelectOptionByte optionBytePortamentoTimes[20];
struct InitializePortamentoTimes {
  InitializePortamentoTimes() {
    optionBytePortamentoTimes[0] = optionByteEnvelopeTimes[0];
    for (uint8_t i = 1; i < 20; ++i) optionBytePortamentoTimes[i] = optionByteEnvelopeTimes[i + 1];
  }
} initializePortamentoTimes;
GEMSelect selectPortamentoTime(20, optionBytePortamentoTimes);
GEMSelect selectEnvelopeSustain(sizeof(optionByteSustain) / sizeof(SelectOptionByte), optionByteSustain);


SelectOptionByte optionByteSynthFxAmount[] = {
  { "-100%", 0 },
  { "-92%", 11 },
  { "-83%", 21 },
  { "-75%", 32 },
  { "-67%", 42 },
  { "-58%", 53 },
  { "-50%", 64 },
  { "-42%", 74 },
  { "-33%", 85 },
  { "-25%", 95 },
  { "-17%", 106 },
  { "-10%", 114 },
  { "-5%", 121 },
  { "-4%", 122 },
  { "-3%", 123 },
  { "-2%", 124 },
  { "-1%", 126 },
  { "Off", SYNTH_FX_AMOUNT_OFF },
  { "+1%", 128 },
  { "+2%", 130 },
  { "+3%", 131 },
  { "+4%", 132 },
  { "+5%", 133 },
  { "+10%", 140 },
  { "+17%", 148 },
  { "+25%", 159 },
  { "+33%", 169 },
  { "+42%", 180 },
  { "+50%", 191 },
  { "+58%", 201 },
  { "+67%", 212 },
  { "+75%", 222 },
  { "+83%", 233 },
  { "+92%", 243 },
  { "+100%", SYNTH_FX_AMOUNT_FULL }
};
GEMSelect selectSynthFxAmount(sizeof(optionByteSynthFxAmount) / sizeof(SelectOptionByte), optionByteSynthFxAmount);

GEMItem menuItemSynthLfoAmount = settingItem<SettingKey::SynthLfoAmount>("Amount", selectSynthFxAmount);


GEMItem menuItemPortamentoTime = settingItem<SettingKey::SynthPortamentoTimeIndex>("Porta", selectPortamentoTime);

GEMItem menuItemEnvelopeAttack = settingItem<SettingKey::EnvelopeAttackIndex>("Attack", selectEnvelopeAttack);
GEMItem menuItemEnvelopeHold = settingItem<SettingKey::EnvelopeHoldIndex>("Hold", selectEnvelopeHold);
GEMItem menuItemEnvelopeDecay = settingItem<SettingKey::EnvelopeDecayIndex>("Decay", selectEnvelopeDecay);
GEMItem menuItemEnvelopeSustain = settingItem<SettingKey::EnvelopeSustainLevel>("Sustain", selectEnvelopeSustain);
GEMItem menuItemEnvelopeRelease = settingItem<SettingKey::EnvelopeReleaseIndex>("Release", selectEnvelopeRelease);
GEMItem menuItemEffectEnvelopeTarget = settingItem<SettingKey::EffectEnvelopeTarget>("Target", selectSynthModTarget);
GEMItem menuItemEffectEnvelopeAmount = settingItem<SettingKey::EffectEnvelopeAmount>("Amount", selectSynthFxAmount);
GEMItem menuItemEffectEnvelopeAttack = settingItem<SettingKey::EffectEnvelopeAttackIndex>("Attack", selectEnvelopeAttack);
GEMItem menuItemEffectEnvelopeHold = settingItem<SettingKey::EffectEnvelopeHoldIndex>("Hold", selectEnvelopeHold);
GEMItem menuItemEffectEnvelopeDecay = settingItem<SettingKey::EffectEnvelopeDecayIndex>("Decay", selectEnvelopeDecay);
GEMItem menuItemEffectEnvelopeSustain = settingItem<SettingKey::EffectEnvelopeSustainLevel>("Sustain", selectEnvelopeSustain);
GEMItem menuItemEffectEnvelopeRelease = settingItem<SettingKey::EffectEnvelopeReleaseIndex>("Release", selectEnvelopeRelease);
GEMItem menuItemEffectEnvelope2Target = settingItem<SettingKey::EffectEnvelope2Target>("Target", selectSynthModTarget);
GEMItem menuItemEffectEnvelope2Amount = settingItem<SettingKey::EffectEnvelope2Amount>("Amount", selectSynthFxAmount);
GEMItem menuItemEffectEnvelope2Attack = settingItem<SettingKey::EffectEnvelope2AttackIndex>("Attack", selectEnvelopeAttack);
GEMItem menuItemEffectEnvelope2Hold = settingItem<SettingKey::EffectEnvelope2HoldIndex>("Hold", selectEnvelopeHold);
GEMItem menuItemEffectEnvelope2Decay = settingItem<SettingKey::EffectEnvelope2DecayIndex>("Decay", selectEnvelopeDecay);
GEMItem menuItemEffectEnvelope2Sustain = settingItem<SettingKey::EffectEnvelope2SustainLevel>("Sustain", selectEnvelopeSustain);
GEMItem menuItemEffectEnvelope2Release = settingItem<SettingKey::EffectEnvelope2ReleaseIndex>("Release", selectEnvelopeRelease);

SelectOptionInt optionIntModWheel[] = { { "TooSlow", 0 }, { "Turtle", 1 }, { "Slow", 2 }, { "Medium", 4 }, { "Fast", 8 }, { "Cheetah", 16 }, { "VeryFast", 32 }, { "Instant", 127 } };
GEMSelect selectModSpeed(sizeof(optionIntModWheel) / sizeof(SelectOptionInt), optionIntModWheel);
GEMItem menuItemModSpeed = settingItem<SettingKey::ModWheelSpeed>("Mod Wheel", selectModSpeed);

GEMItem menuItemVelSpeed = settingItem<SettingKey::VelWheelSpeed>("Vel Wheel", selectModSpeed);

SelectOptionInt optionIntPBWheel[] = { { "TooSlow", 64 }, { "Turtle", 128 }, { "Slow", 256 }, { "Medium", 512 }, { "Fast", 1024 }, { "Cheetah", 2048 }, { "VeryFast", 4096 }, { "Instant", 16384 } };
GEMSelect selectPBSpeed(sizeof(optionIntPBWheel) / sizeof(SelectOptionInt), optionIntPBWheel);
GEMItem menuItemPBSpeed = settingItem<SettingKey::PBWheelSpeed>("PB Wheel", selectPBSpeed);

// --- Sampler presets -------------------------------------------------------
// A sampler sound's samples are fixed, so their name is shown read-only. Each
// amp envelope stage offers "Smpl" (each sample's own per-region value) before
// the usual values; choosing a value replaces that stage for every region.
char samplerInstrumentMenuLabel[40] = "Smpl:";
void samplerInstrumentMenuAction() {}
GEMItem menuItemSamplerInstrument(samplerInstrumentMenuLabel, samplerInstrumentMenuAction, true);
GEMPage menuPageSamplerAmpEnv("Amp Env", menuPageSynth);
GEMItem menuGotoSamplerAmpEnv("Amp Env", menuPageSamplerAmpEnv);

constexpr uint8_t SAMPLER_ENVELOPE_INST = 255;
constexpr uint8_t SAMPLER_ENVELOPE_STAGES = 5;
constexpr uint8_t ENVELOPE_TIME_OPTION_COUNT = sizeof(optionByteEnvelopeTimes) / sizeof(SelectOptionByte);
constexpr uint8_t SUSTAIN_OPTION_COUNT = sizeof(optionByteSustain) / sizeof(SelectOptionByte);
SelectOptionByte optionByteSamplerEnvelopeTimes[ENVELOPE_TIME_OPTION_COUNT + 1];
SelectOptionByte optionByteSamplerSustain[SUSTAIN_OPTION_COUNT + 1];
struct InitializeSamplerEnvelopeOptions {
  InitializeSamplerEnvelopeOptions() {
    optionByteSamplerEnvelopeTimes[0] = { "Smpl", SAMPLER_ENVELOPE_INST };
    for (uint8_t i = 0; i < ENVELOPE_TIME_OPTION_COUNT; ++i) optionByteSamplerEnvelopeTimes[i + 1] = optionByteEnvelopeTimes[i];
    optionByteSamplerSustain[0] = { "Smpl", SAMPLER_ENVELOPE_INST };
    for (uint8_t i = 0; i < SUSTAIN_OPTION_COUNT; ++i) optionByteSamplerSustain[i + 1] = optionByteSustain[i];
  }
} initializeSamplerEnvelopeOptions;
GEMSelect selectSamplerEnvelopeTime(ENVELOPE_TIME_OPTION_COUNT + 1, optionByteSamplerEnvelopeTimes);
GEMSelect selectSamplerSustain(SUSTAIN_OPTION_COUNT + 1, optionByteSamplerSustain);

uint8_t samplerEnvelopeChoices[SAMPLER_ENVELOPE_STAGES] = {
  SAMPLER_ENVELOPE_INST, SAMPLER_ENVELOPE_INST, SAMPLER_ENVELOPE_INST, SAMPLER_ENVELOPE_INST, SAMPLER_ENVELOPE_INST
};
struct SamplerEnvelopeStage {
  uint8_t overrideBit;
  SettingKey key;
  uint8_t* runtimeValue;
};
const SamplerEnvelopeStage samplerEnvelopeStages[SAMPLER_ENVELOPE_STAGES] = {
  { SAMPLER_ENVELOPE_OVERRIDE_ATTACK, SettingKey::EnvelopeAttackIndex, &envelopeAttackIndex },
  { SAMPLER_ENVELOPE_OVERRIDE_HOLD, SettingKey::EnvelopeHoldIndex, &envelopeHoldIndex },
  { SAMPLER_ENVELOPE_OVERRIDE_DECAY, SettingKey::EnvelopeDecayIndex, &envelopeDecayIndex },
  { SAMPLER_ENVELOPE_OVERRIDE_SUSTAIN, SettingKey::EnvelopeSustainLevel, &envelopeSustainLevel },
  { SAMPLER_ENVELOPE_OVERRIDE_RELEASE, SettingKey::EnvelopeReleaseIndex, &envelopeReleaseIndex },
};

void refreshSamplerEnvelopeChoices() {
  const uint8_t mask = compactSamplerEnvelopeOverride();
  for (uint8_t stage = 0; stage < SAMPLER_ENVELOPE_STAGES; ++stage) {
    const SamplerEnvelopeStage& s = samplerEnvelopeStages[stage];
    samplerEnvelopeChoices[stage] = (mask & s.overrideBit) ? *s.runtimeValue : SAMPLER_ENVELOPE_INST;
  }
}

void saveSamplerEnvelopeChoice(GEMCallbackData data) {
  const uint8_t stage = data.valByte;
  if (stage >= SAMPLER_ENVELOPE_STAGES) {
    return;
  }
  const SamplerEnvelopeStage& s = samplerEnvelopeStages[stage];
  const uint8_t choice = samplerEnvelopeChoices[stage];
  uint8_t mask = compactSamplerEnvelopeOverride();
  if (choice == SAMPLER_ENVELOPE_INST) {
    mask = static_cast<uint8_t>(mask & ~s.overrideBit);
  } else {
    mask = static_cast<uint8_t>(mask | s.overrideBit);
    *s.runtimeValue = choice;
    settings[static_cast<uint8_t>(s.key)] = choice;
    updateEnvelopeParamsFromSettings();
  }
  setCompactSamplerEnvelopeOverride(mask);
  markSettingsDirty();
}

GEMItem menuItemSamplerAttack("Attack", samplerEnvelopeChoices[0], selectSamplerEnvelopeTime, saveSamplerEnvelopeChoice, static_cast<byte>(0));
GEMItem menuItemSamplerHold("Hold", samplerEnvelopeChoices[1], selectSamplerEnvelopeTime, saveSamplerEnvelopeChoice, static_cast<byte>(1));
GEMItem menuItemSamplerDecay("Decay", samplerEnvelopeChoices[2], selectSamplerEnvelopeTime, saveSamplerEnvelopeChoice, static_cast<byte>(2));
GEMItem menuItemSamplerSustain("Sustain", samplerEnvelopeChoices[3], selectSamplerSustain, saveSamplerEnvelopeChoice, static_cast<byte>(3));
GEMItem menuItemSamplerRelease("Release", samplerEnvelopeChoices[4], selectSamplerEnvelopeTime, saveSamplerEnvelopeChoice, static_cast<byte>(4));

bool synthMenuShowsSampler = false;

void updateSynthMenuVisibility() {
  menuItemPortamentoTime.hide(!isMonoPlaybackMode(playbackMode));
  bool arpSelected = isArpPlaybackMode(playbackMode);
  menuItemArpNoteLength.hide(!arpSelected);
  menuItemArpSpeed.hide(!arpSelected);
  menuItemArpDirection.hide(!arpSelected);

  // A sampler preset shows only the edits the sampler supports.
  const bool sampler = compactSamplerRequestedName()[0] != '\0';
  snprintf(samplerInstrumentMenuLabel, sizeof(samplerInstrumentMenuLabel), "Smpl: %s", compactSamplerRequestedName());
  refreshSamplerEnvelopeChoices();
  menuItemSamplerInstrument.hide(!sampler);
  menuGotoSamplerAmpEnv.hide(!sampler);
  menuGotoSynthAmpEnv.hide(sampler);
  menuGotoSynthWavetableLoad.hide(sampler);
  menuItemSynthWavetablePosition.hide(sampler);
  menuGotoSynthFx1.hide(sampler);
  menuGotoSynthFx2.hide(sampler);
  menuGotoSynthLfo.hide(sampler);
  menuItemSynthModTarget.hide(sampler);
  if (sampler != synthMenuShowsSampler) {
    synthMenuShowsSampler = sampler;
    GEMPage* page = menu.getCurrentMenuPage();
    if (!virtualListMenuIsActive()
        && (page == &menuPageSynth || page == &menuPageSynthAmpEnv || page == &menuPageSamplerAmpEnv)) {
      menuSynthOptionsHome();
    }
  }
}

void playbackModeChanged() {
  playbackMode = normalizeSynthPlaybackMode(playbackMode);
  resetSynthFreqs();
  updateSynthMenuVisibility();
}

// Call this procedure to return to the main menu
void menuHome() {
  deactivateVirtualListMenu();
  resetVirtualListLauncherScrollTracking(false);
  restoreVirtualListLauncherLabels();
  menu.setMenuPageCurrent(menuPageMain);
  dismissCommandWheelOverlay();
  menu.drawMenu();
}

void menuSynthOptionsHome() {
  deactivateVirtualListMenu();
  resetVirtualListLauncherScrollTracking(false);
  restoreVirtualListLauncherLabels();
  menu.setMenuPageCurrent(menuPageSynth);
  dismissCommandWheelOverlay();
  menu.drawMenu();
}

void rebuildRuntimeStateFromCurrentSelection() {
  updateLayoutAndRotate();
  refreshMidiRouting();
  resetSynthFreqs();
}

void addPreviewMenuItem(GEMPage& page, GEMItem& item, void (*previewCallback)(GEMPreviewCallbackData) = previewSetting) {
  page.addMenuItem(item);
  item.setPreviewCallback(previewCallback);
}

void updateLayoutAndRotate() {
  applyLayout();
  applyDeviceDisplayRotation();
}

void loadDeviceRotationFromCurrentLayout() {
  deviceRotation = userGeometryRuntime.active && userGeometryRuntime.layoutObjectSelected
    ? userGeometryRuntime.deviceRotation % 4
    : current.layout().deviceRotation % 4;
  settings[static_cast<uint8_t>(SettingKey::DeviceRotation)] = deviceRotation;
}

/*
    This procedure was declared already and is being defined now.
    It's run when the transposition is changed via the menu.
    It sets the current transposition to the selected value.
    Transposition changes sounded notes, scale membership, and
    palette-derived colors while keeping the physical layout in place.
    The menu doesn't change because the transpose is a spinner select.
  */
void changeTranspose() {  // when you change the transpose via the menu
  // 1) Save to flash (biased by +128):
  settings[static_cast<uint8_t>(SettingKey::CurrentTransposeSteps)] = uint8_t(transposeSteps + 128);
  markSettingsDirty();
  // 2) Apply it:
  current.transpose = transposeSteps;
  assignPitches();
  applyScale();
  updateSynthWithNewFreqs();
}

void createProfileMenuItems() {
  for (uint8_t i = 0; i < PROFILE_COUNT; ++i) {
    if (i == 0) {
      snprintf(loadProfileLabels[i], sizeof(loadProfileLabels[i]), "Load Boot/Auto-Save");
    } else {
      snprintf(loadProfileLabels[i], sizeof(loadProfileLabels[i]), "Load Slot %u", static_cast<unsigned>(i));
    }
    menuItemLoadProfile[i] = &loadProfileItemPool.construct(
      i, loadProfileLabels[i], loadProfileMenu, i);
    menuPageProfiles.addMenuItem(*menuItemLoadProfile[i]);
  }
  for (uint8_t i = 0; i < PROFILE_COUNT; ++i) {
    if (i == 0) {
      snprintf(saveProfileLabels[i], sizeof(saveProfileLabels[i]), "Save Boot/Auto-Save");
    } else {
      snprintf(saveProfileLabels[i], sizeof(saveProfileLabels[i]), "Save Slot %u", static_cast<unsigned>(i));
    }
    menuItemSaveProfile[i] = &saveProfileItemPool.construct(
      i, saveProfileLabels[i], saveProfileMenu, i);
    menuPageProfiles.addMenuItem(*menuItemSaveProfile[i]);
  }
}

void setupTuningMenuPage() {
  menuPageMain.addMenuItem(menuGotoTuning);
}

void setupLayoutMenuPage() {
  menuPageMain.addMenuItem(menuGotoLayout);
}

void setupScalesMenuPage() {
  menuPageMain.addMenuItem(menuGotoScales);
}

void setupColorsMenuPage() {
  menuPageMain.addMenuItem(menuGotoColors);
  addPreviewMenuItem(menuPageColors, menuItemColor);
  addPreviewMenuItem(menuPageColors, menuItemBright);
  addPreviewMenuItem(menuPageColors, menuItemLedCurrentLimit);
  addPreviewMenuItem(menuPageColors, menuItemAnimate);
  addPreviewMenuItem(menuPageColors, menuItemRestLedLevel);
  addPreviewMenuItem(menuPageColors, menuItemDimLedLevel);
}

void setupSynthMenuLink() {
  menuPageMain.addMenuItem(menuGotoSynth);
}

void setupSynthMenuPage() {
  menuPageSynth.addMenuItem(menuItemSamplerInstrument);
  menuPageSynth.addMenuItem(menuItemPlayback);
  addPreviewMenuItem(menuPageSynth, menuItemSynthOutputVolume, previewSynthOutputVolume);
  // menuItemAudioD added here for hardware V1.2
  addPreviewMenuItem(menuPageSynth, menuItemArpSpeed);
  addPreviewMenuItem(menuPageSynth, menuItemArpDirection);
  addPreviewMenuItem(menuPageSynth, menuItemArpNoteLength);
  addPreviewMenuItem(menuPageSynth, menuItemPortamentoTime);
  updateCurrentSynthWavetableMenuLabel();
  menuPageSynth.addMenuItem(menuGotoSynthWavetableLoad);
  addPreviewMenuItem(menuPageSynth, menuItemSynthWavetablePosition);
  addPreviewMenuItem(menuPageSynth, menuItemSynthDrive);
  menuPageSynth.addMenuItem(menuGotoSynthAmpEnv);
  menuPageSynth.addMenuItem(menuGotoSamplerAmpEnv);
  menuPageSamplerAmpEnv.addMenuItem(menuItemSamplerAttack);
  menuPageSamplerAmpEnv.addMenuItem(menuItemSamplerHold);
  menuPageSamplerAmpEnv.addMenuItem(menuItemSamplerDecay);
  menuPageSamplerAmpEnv.addMenuItem(menuItemSamplerSustain);
  menuPageSamplerAmpEnv.addMenuItem(menuItemSamplerRelease);
  addPreviewMenuItem(menuPageSynthAmpEnv, menuItemEnvelopeAttack);
  addPreviewMenuItem(menuPageSynthAmpEnv, menuItemEnvelopeHold);
  addPreviewMenuItem(menuPageSynthAmpEnv, menuItemEnvelopeDecay);
  addPreviewMenuItem(menuPageSynthAmpEnv, menuItemEnvelopeSustain);
  addPreviewMenuItem(menuPageSynthAmpEnv, menuItemEnvelopeRelease);
  menuPageSynth.addMenuItem(menuGotoSynthFx1);
  addPreviewMenuItem(menuPageSynthFx1, menuItemEffectEnvelopeTarget);
  addPreviewMenuItem(menuPageSynthFx1, menuItemEffectEnvelopeAmount);
  addPreviewMenuItem(menuPageSynthFx1, menuItemEffectEnvelopeAttack);
  addPreviewMenuItem(menuPageSynthFx1, menuItemEffectEnvelopeHold);
  addPreviewMenuItem(menuPageSynthFx1, menuItemEffectEnvelopeDecay);
  addPreviewMenuItem(menuPageSynthFx1, menuItemEffectEnvelopeSustain);
  addPreviewMenuItem(menuPageSynthFx1, menuItemEffectEnvelopeRelease);
  menuPageSynth.addMenuItem(menuGotoSynthFx2);
  addPreviewMenuItem(menuPageSynthFx2, menuItemEffectEnvelope2Target);
  addPreviewMenuItem(menuPageSynthFx2, menuItemEffectEnvelope2Amount);
  addPreviewMenuItem(menuPageSynthFx2, menuItemEffectEnvelope2Attack);
  addPreviewMenuItem(menuPageSynthFx2, menuItemEffectEnvelope2Hold);
  addPreviewMenuItem(menuPageSynthFx2, menuItemEffectEnvelope2Decay);
  addPreviewMenuItem(menuPageSynthFx2, menuItemEffectEnvelope2Sustain);
  addPreviewMenuItem(menuPageSynthFx2, menuItemEffectEnvelope2Release);
  menuPageSynth.addMenuItem(menuGotoSynthLfo);
  addPreviewMenuItem(menuPageSynthLfo, menuItemSynthLfoTarget);
  addPreviewMenuItem(menuPageSynthLfo, menuItemSynthLfoAmount);
  addPreviewMenuItem(menuPageSynthLfo, menuItemSynthLfoWave);
  addPreviewMenuItem(menuPageSynthLfo, menuItemSynthLfoSpeed);
  addPreviewMenuItem(menuPageSynth, menuItemSynthModTarget);
  addPreviewMenuItem(menuPageSynth, menuItemSynthModAmount);
  addPreviewMenuItem(menuPageSynth, menuItemSynthVibratoSpeed);
  addPreviewMenuItem(menuPageSynth, menuItemSynthBPM);
  addPreviewMenuItem(menuPageSynth, menuItemMetronomeMode);
  addPreviewMenuItem(menuPageSynth, menuItemMetronomeSignature);
  menuPageSynth.addMenuItem(menuGotoSynthPresetLoad);
  menuPageSynth.addMenuItem(menuGotoSynthPresetSave);
  createSynthWavetableMenuItems();
  createSynthPresetMenuItems();
  updateSynthMenuVisibility();
}

void setupMidiMenuPage() {
  menuPageOptions.addMenuItem(menuItemSelectMIDIChannel);
  menuPageOptions.addMenuItem(menuItemSelectMPEMode);
  menuPageOptions.addMenuItem(menuItemMPEpitchBend);
  menuPageOptions.addMenuItem(menuItemSelectMPELowChannel);
  menuPageOptions.addMenuItem(menuItemSelectMPEHighChannel);
  menuPageOptions.addMenuItem(menuItemToggleMPELowPriority);
  menuPageOptions.addMenuItem(menuItemToggleExtraMPE);
  menuPageOptions.addMenuItem(menuItemSelectCC74value);
  menuPageOptions.addMenuItem(menuItemRolandMT32);
  menuPageOptions.addMenuItem(menuItemGeneralMidi);
}

void setupControlMenuPage() {
  addPreviewMenuItem(menuPageOptions, menuItemVelSpeed);
  addPreviewMenuItem(menuPageOptions, menuItemPBSpeed);
  addPreviewMenuItem(menuPageOptions, menuItemModSpeed);
  addPreviewMenuItem(menuPageOptions, menuItemPBBehave);
  addPreviewMenuItem(menuPageOptions, menuItemModBehave);
}

void setupProfileMenuPages() {
  menuPageMain.addMenuItem(menuGotoProfiles);
  menuPageProfiles.addMenuItem(menuItemAutoSave);
  createProfileMenuItems();
}

void setupSerialDebugMenuPage() {
  menuPageSerialDebug.addMenuItem(menuItemSerialDebugEnabled);
  menuPageSerialDebug.addMenuItem(menuItemSerialDebugGeneral);
  menuPageSerialDebug.addMenuItem(menuItemSerialDebugHeap);
  menuPageSerialDebug.addMenuItem(menuItemSerialDebugAudio);
  updateSerialDebugMenuVisibility();
}

void formatStorageStatusPath(uint8_t issueIndex) {
  const char* path = storageHealthIssuePath(issueIndex);
  size_t length = strlen(path);
  if (length < sizeof(storageStatusPathLabels[issueIndex])) {
    snprintf(storageStatusPathLabels[issueIndex],
             sizeof(storageStatusPathLabels[issueIndex]),
             "%s",
             path);
    return;
  }
  const char* basename = strrchr(path, '/');
  basename = basename && basename[1] ? basename + 1 : path;
  size_t basenameLength = strlen(basename);
  if (basenameLength < sizeof(storageStatusPathLabels[issueIndex])) {
    snprintf(storageStatusPathLabels[issueIndex],
             sizeof(storageStatusPathLabels[issueIndex]),
             "%s",
             basename);
    return;
  }
  snprintf(storageStatusPathLabels[issueIndex],
           sizeof(storageStatusPathLabels[issueIndex]),
           "%.8s...%s",
           basename,
           basename + basenameLength - 8);
}

void populateStorageStatusMenuPage() {
  menuItemStorageSummary = &storageSummaryItemPool.construct(0, storageHealthSummaryLabel());
  menuPageStorageStatus.addMenuItem(*menuItemStorageSummary);
  for (uint8_t index = 0; index < storageHealthIssueCount(); ++index) {
    formatStorageStatusPath(index);
    snprintf(storageStatusReasonLabels[index],
             sizeof(storageStatusReasonLabels[index]),
             "  %s",
             storageHealthIssueReason(index));
    menuItemStorageIssuePath[index] = &storagePathItemPool.construct(
      index, storageStatusPathLabels[index]);
    menuItemStorageIssueReason[index] = &storageReasonItemPool.construct(
      index, storageStatusReasonLabels[index]);
    menuPageStorageStatus.addMenuItem(*menuItemStorageIssuePath[index]);
    menuPageStorageStatus.addMenuItem(*menuItemStorageIssueReason[index]);
  }
}

void setupAdvancedMenuPage() {
  menuPageOptions.addMenuItem(menuItemShiftColor);
  menuPageOptions.addMenuItem(menuItemDisplayPlayedNotes);
  menuPageOptions.addMenuItem(menuGotoApps);
  menuPageOptions.addMenuItem(menuGotoAdvanced);
  menuPageAdvanced.addMenuItem(menuItemVersion);
  menuPageAdvanced.addMenuItem(menuItemHardware);
  menuPageAdvanced.addMenuItem(menuItemRotary);
  menuPageAdvanced.addMenuItem(menuItemCommandEncoder);
  menuPageAdvanced.addMenuItem(menuItemBootAnimation);
  menuPageAdvanced.addMenuItem(menuGotoStorageStatus);
  // menuPageAdvanced.addMenuItem(menuItemWheelAlt); // not sure why we have this, so I'm hiding it for now
  menuPageAdvanced.addMenuItem(menuItemResetDefaults);
  menuPageAdvanced.addMenuItem(menuItemUSBBootloader);
  menuPageAdvanced.addMenuItem(menuGotoSerialDebug);
  addPreviewMenuItem(menuPageAdvanced, menuItemLedTest, previewLedTest);
  menuPageAdvanced.addMenuItem(menuItemColorDithering);
  addPreviewMenuItem(menuPageAdvanced, menuItemLedFrameCoarse, previewLedFramePeriod);
  addPreviewMenuItem(menuPageAdvanced, menuItemLedFrameFine, previewLedFramePeriod);
  updateLedDitherMenuVisibility();
}

void setupMainSynthPresetLoadMenuItem() {
  menuPageMain.addMenuItem(menuGotoMainSynthPresetLoad);
  menuPageMain.addMenuItem(menuItemMainAudioD);
}

void setupOptionsMenuPage() {
  menuPageMain.addMenuItem(menuGotoOptions);
}

void setupTransposeMenuItem() {
  addPreviewMenuItem(menuPageMain, menuItemTransposeSteps, previewTranspose);
}

void drawMenuFrameOverlays() {
  GEMAppearance* appearance = menu.getCurrentAppearance();
  if (appearance && appearance->menuPageScreenTopOffset == MENU_PAGE_SCREEN_TOP_OFFSET) {
    GEMPage* currentPage = menu.getCurrentMenuPage();
    u8g2.setDrawColor(0);
    u8g2.drawBox(0, 0, u8g2.getDisplayWidth(), MENU_HEADER_DIVIDER_Y);
    u8g2.setDrawColor(1);
    drawCenteredMenuHeaderTitle(currentPage ? currentPage->getTitle() : "");
    u8g2.drawHLine(0, MENU_HEADER_DIVIDER_Y, u8g2.getDisplayWidth());
  }
  drawSequencerMenuFilenameHeader();
  drawPlayedNoteBadgeOnMenuFrame();
}

void setupMenu() {
  initTransposeOptions();
  updateMainMenuDynamicLabels();
  menu.setSplashDelay(0);
  menu.setFontSmall(GEM_FONT_BIG, 6, 12);
  menu.init();
  u8g2.enableAsyncTransfers();
  menu.setDrawMenuCallback(drawMenuFrameOverlays);
  menu.invertKeysDuringEdit(true);  // Invert rotary direction when editing a value
  /*
      addMenuItem procedure adds that GEM object to the given page.
      The menu items appear in the order they are added.
      To change the order of the menu, change the order in the code below.
    */
  setupTuningMenuPage();
  setupLayoutMenuPage();
  setupScalesMenuPage();
  createUserGeometryMenuItems();
  setupMainSynthPresetLoadMenuItem();
  setupColorsMenuPage();
  setupTransposeMenuItem();
  setupSynthMenuLink();
  setupMidiMenuPage();
  setupControlMenuPage();
  setupSerialDebugMenuPage();
  setupAdvancedMenuPage();
  setupProfileMenuPages();
  setupSynthMenuPage();
  setupSequencerMenu();
  setupOptionsMenuPage();
}
