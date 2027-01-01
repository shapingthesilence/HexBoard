"""HexBoard Sync numbers synth settings by their position in the firmware's list."""
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]


def main():
    listed = (ROOT / "src/firmware/storage/SettingKeys.inc.h").read_text()
    firmware = {name: number for number, name in enumerate(re.findall(r"^HEXBOARD_SETTING\((\w+),", listed, re.M))}
    models = (ROOT / "src/firmware/storage/PersistentDataModels.h").read_text()
    in_sounds = set(re.findall(r"SettingKey::(\w+)", models.split("synthPresetKeys = {")[1].split("};")[0]))
    web = (ROOT / "web/src/catalogs/synthPresets.ts").read_text().split("SynthSettingKey = {")[1].split("}")[0]
    sync = {name: int(number) for name, number in re.findall(r"(\w+): (\d+)", web)}
    problems = [f"{name} is {firmware.get(name)} in SettingKeys.inc.h but {number} in web/src/catalogs/synthPresets.ts"
                for name, number in sync.items() if firmware.get(name) != number]
    problems += [f"{name} is saved with sounds but missing from web/src/catalogs/synthPresets.ts"
                 for name in sorted(in_sounds - set(sync))]
    problems += [f"{name} is in web/src/catalogs/synthPresets.ts but sounds do not save it (synthPresetKeys)"
                 for name in sorted(set(sync) - in_sounds)]
    print("\n".join(problems) or f"{len(sync)} sound settings have the same numbers in the firmware and Sync")
    return bool(problems)


if __name__ == "__main__":
    sys.exit(main())
