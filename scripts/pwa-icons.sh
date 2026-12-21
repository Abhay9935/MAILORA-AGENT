#!/bin/sh
# Optional regeneration after editing mark.svg. Requires Inkscape.
set -eu
cd "$(dirname "$0")/../apps/web/public"
raster() {
  inkscape --pipe --export-type=png --export-width="$1" --export-filename="$2"
}
for size in 192 512; do
  raster "$size" "icon-$size.png" < mark.svg
done
# Apple supplies its own rounded corners. Maskable marks must fit a 40% radius.
sed 's/ rx="12"//' mark.svg | raster 180 apple-touch-icon.png
sed 's/ rx="12"//;s/<path/<path transform="translate(3 3) scale(.85)"/' mark.svg | raster 512 maskable-512.png
sed 's|<rect[^>]*/>||' mark.svg | raster 96 badge-96.png
