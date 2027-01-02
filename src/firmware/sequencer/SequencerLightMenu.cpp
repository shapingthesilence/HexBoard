#include "SequencerLightMenu.h"

#include "SequencerLightSettings.h"
#include "SequencerMemory.h"
#include "../menu/CommandWheelOverlay.h"
#include "../menu/MenuAndDisplay.h"

namespace sequencer {
namespace {

const SelectOptionByte accentEveryOptions[] = {
  { "Off", kStepAccentOff },
  { " 2", 2 },
  { " 3", 3 },
  { " 4", 4 },
  { " 5", 5 },
  { " 6", 6 },
  { " 7", 7 },
  { " 8", 8 }
};

const SelectOptionByte stepColorOptions[] = {
  { "Note", kStepColorNote },
  { "Regular", kStepColorRegular }
};

const SelectOptionByte stepHueOptions[] = {
  { "Red", kStepHueRed },
  { "Orange", kStepHueOrange },
  { "Yellow", kStepHueYellow },
  { "Lime", kStepHueLime },
  { "Green", kStepHueGreen },
  { "Teal", kStepHueTeal },
  { "Cyan", kStepHueCyan },
  { "Lt Blue", kStepHueLightBlue },
  { "Blue", kStepHueBlue },
  { "Indigo", kStepHueIndigo },
  { "Purple", kStepHuePurple },
  { "Magenta", kStepHueMagenta },
  { "Pink", kStepHuePink }
};

void accentEveryMenuCallback(GEMCallbackData /*callbackData*/) {
  persistLightSettingsToProfile();
}

void stepColorMenuCallback(GEMCallbackData /*callbackData*/) {
  persistLightSettingsToProfile();
  refreshLightSettingsMenu(true);
}

void stepHueMenuCallback(GEMCallbackData /*callbackData*/) {
  persistLightSettingsToProfile();
}

void previewStepHue(GEMPreviewCallbackData previewData) {
  stepHueMutable() = normalizeStepHue(previewData.previewValByte);
}

struct Data {
  explicit Data(GEMPage& page) : sequencerPage(page) {}

  GEMPage& sequencerPage;
  GEMPage lightSettingsPage{"Seq Lights", sequencerPage};
  GEMSelect accentEverySelect = choiceMenu(accentEveryOptions);
  GEMSelect stepColorSelect = choiceMenu(stepColorOptions);
  GEMSelect stepHueSelect = choiceMenu(stepHueOptions);
  GEMItem lightSettingsLink{"Seq Lights", lightSettingsPage};
  GEMItem accentEveryItem{"Accent Every", stepAccentEveryMutable(), accentEverySelect, accentEveryMenuCallback};
  GEMItem stepColorItem{"Step Color", stepColorModeMutable(), stepColorSelect, stepColorMenuCallback};
  GEMItem stepHueItem{"Step Hue", stepHueMutable(), stepHueSelect, stepHueMenuCallback};
};
Data* data = nullptr;

}  // namespace

bool allocateLightMenu(GEMPage& sequencerMenuPage) { return allocate(data, sequencerMenuPage); }
void freeLightMenu() { release(data); }

void refreshLightSettingsMenu(bool redrawMenu) {
  data->stepHueItem.hide(stepColorMode() != kStepColorRegular);
  if (redrawMenu && menu.getCurrentMenuPage() == &data->lightSettingsPage) {
    dismissCommandWheelOverlay();
    menu.drawMenu();
  }
}

void setupLightSettingsMenu() {
  GEMPage& page = data->lightSettingsPage;
  GEMItem& hueItem = data->stepHueItem;
  hueItem.setPreviewCallback(previewStepHue);

  page.addMenuItem(data->accentEveryItem);
  page.addMenuItem(data->stepColorItem);
  page.addMenuItem(hueItem);
  refreshLightSettingsMenu(false);
  data->sequencerPage.addMenuItem(data->lightSettingsLink);
}

}  // namespace sequencer
