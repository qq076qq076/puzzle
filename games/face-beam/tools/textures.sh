#!/bin/sh
set -eu
# Run in games/face-beam with Basis Universal 1.16.3 on PATH.
for name in brick_wall_001 grey_plaster clay_roof_tiles asphalt_02 concrete_pavement; do
  for channel in Diffuse nor_gl Rough; do
    base=assets/${name}_${channel}
    case "$channel" in
      Diffuse) set -- -q 255 ;;
      nor_gl) set -- -uastc -uastc_level 2 -normal_map ;;
      Rough) set -- -q 240 -linear ;;
    esac
    basisu -ktx2 -mipmap -y_flip "$@" -file "$base.jpg" -output_file "$base.ktx2"
  done
done
