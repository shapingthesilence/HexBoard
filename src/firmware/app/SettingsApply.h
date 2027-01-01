#pragma once

// Decodes the active profile's settings into every subsystem's runtime state,
// then rebuilds pitch, routing, colors and the menu choices that depend on
// them. Menu edits, profile loads, factory reset and startup all come here.
void syncSettingsToRuntime(bool redrawMenu = true);
