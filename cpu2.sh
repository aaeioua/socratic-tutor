cd ~/socratic-tutor-materials/parser-trial
export MINERU_TELEMETRY_DISABLED=1 HF_HOME=$PWD/hf HF_HUB_OFFLINE=1
run(){ local tag=$1 b=$2; shift 2; mkdir -p out/$tag/$b; /usr/bin/time -f "$tag $b %es wall %MKB peak %PCPU" -a -o times.txt "$@" > out/$tag/$b.log 2>&1 || echo "$tag $b FAILED" >> times.txt; }
D="--to json --to md --image-export-mode placeholder --enrich-formula --device cpu --artifacts-path docling-models --ocr-engine rapidocr"
run docling-ocr hungerford venv-docling/bin/docling convert sub-hungerford.pdf --output out/docling-ocr/hungerford $D --ocr-mode full_page
for b in lecun judson hungerford; do run docling $b venv-docling/bin/docling convert sub-$b.pdf --output out/docling/$b $D; done
echo done >> times.txt
