# PROTOTYPE: CPU-heavy parsers one at a time, so timings are clean
cd ~/socratic-tutor-materials/parser-trial
export MINERU_TELEMETRY_DISABLED=1 HF_HOME=$PWD/hf HF_HUB_OFFLINE=1
run(){ local tag=$1 b=$2; shift 2; mkdir -p out/$tag/$b; /usr/bin/time -f "$tag $b %es wall %MKB peak %PCPU" -a -o times.txt "$@" > out/$tag/$b.log 2>&1 || echo "$tag $b FAILED" >> times.txt; }
for b in hungerford lecun judson; do
  run mineru-auto $b venv-mineru/bin/mineru-kit parse sub-$b.pdf -o out/mineru-auto/$b --tier basic -f zip --ocr-mode auto
done
run mineru-ocr hungerford venv-mineru/bin/mineru-kit parse sub-hungerford.pdf -o out/mineru-ocr/hungerford --tier basic -f zip --ocr-mode ocr
for b in hungerford lecun judson; do
  run docling $b venv-docling/bin/docling convert sub-$b.pdf --output out/docling/$b --to json --to md --image-export-mode placeholder --enrich-formula --device cpu --artifacts-path docling-models --ocr-engine rapidocr
done
run docling-ocr hungerford venv-docling/bin/docling convert sub-hungerford.pdf --output out/docling-ocr/hungerford --to json --to md --image-export-mode placeholder --enrich-formula --device cpu --artifacts-path docling-models --ocr-engine rapidocr --ocr-mode full_page
echo done >> times.txt
