# Sounds
summary: Choose, try and save the sounds of the built-in synth.

## Choose a sound {#choose-sound}
A **sound** is a saved setup of the built-in synth. The main menu's **Sound**
row shows the one loaded and opens the **Sounds** list, where sounds are kept
in folders. The supplied ones are in Basses, Leads, Pads and Plucks.

Rest the highlight on a sound and it plays from the keys at once, marked with
headphones, without being chosen. A diamond stays on the loaded sound. Press to
load the highlighted one. Trying a sound never saves anything.

step: Turn down to Sound.
show: cw 3
until: page=HexBoard label=Sound

step: Press to open the Sounds list.
show: click
until: page=Sounds list=yes

step: Turn down to the Leads folder.
show: cw 3
until: page=Sounds list=yes ~label=Leads

step: Press to open the folder.
show: click
until: page=Sounds list=yes ~label=Blank

step: Turn down two clicks, rest, and play: you are trying this sound.
show: cw 2
until: page=Sounds list=yes ~label="Bleep Bloop"

step: Press to load it.
show: click
until: page=HexBoard label=Sound
then: A star before the name, as in Sound:*Bleep Bloop, means the sound has been changed since it was loaded or saved.

## Favorites and Blank {#favorites}
start: cw 3; click
begin: Open Sound from the main menu.

Two rows come before the folders. **Favorites** lists the sounds you have
marked as favourites in HexBoard Sync, from every folder. **Blank** loads a
plain starting sound to build your own from.

step: Press on Favorites to open it.
show: click
until: page=Favorites list=yes

step: Turn up to the Back arrow and press to return to the folders.
show: ccw 1; click
until: page=Sounds list=yes

## Save a sound {#save-sound}
start: cw 7; click
begin: Open Synth from the main menu.

When you have shaped a sound you like (next chapter), keep it with **Save
Sound**, the last row of the Synth page. The list that opens shows the same
folders. **New Sound** saves a new sound in the folder you are looking at.
Pressing on an existing sound replaces that sound with the one you are
playing.

step: Turn counterclockwise two clicks, past Back and round to Save Sound.
show: ccw 2
until: page=Synth label="Save Sound"

step: Press to open the list.
show: click
until: page="Save Sound" list=yes

step: Turn up to the Back arrow and press, saving nothing.
show: ccw 1; click
until: page=Synth
then: Rename, move and delete sounds from HexBoard Sync's Synth Editor.
