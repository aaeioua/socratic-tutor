#!/bin/sh
# What .github/workflows/images.yml does with a version that is tested:
#   release.sh check TAG              fails if the tag isn't the version in package.json and compose.yaml
#   release.sh upload IMAGE FOLDER    uploads the images in FOLDER, amd64.tar and arm64.tar, without a name,
#                                     and fails if the version is there already
#   release.sh publish IMAGE FOLDER   gives both the version as their one name, which can't be undone
# IMAGE is without a version, such as ghcr.io/aaeioua/socratic-tutor.
set -eu
cd "$(dirname "$0")/.."
version=$(node -p 'JSON.parse(fs.readFileSync("package.json", "utf8")).version')

fail() {
  echo "$1" >&2
  exit 1
}

if [ "$1" = check ]; then
  [ "$2" = "v$version" ] || fail "The tag is $2, but package.json has version $version."
  grep -qx " *image: ghcr\.io/aaeioua/socratic-tutor:$(echo "$version" | sed 's/\./\\./g')" compose.yaml ||
    fail "compose.yaml doesn't name version $version."
  exit
fi

image=$2 folder=$3
KINDS="amd64 arm64"
# A registry for trying this out has no certificate.
case $image in localhost:*) tls=false ;; *) tls=true ;; esac

# Only a clear answer counts as "not there". No network or no permission doesn't.
check_is_new() {
  if answer=$(skopeo inspect --raw --tls-verify=$tls "docker://$image:$version" 2>&1); then
    fail "$image:$version is there already, and a version is never changed."
  fi
  case $answer in
    *"manifest unknown"*) ;;
    *) fail "Can't tell whether $image:$version is there: $answer" ;;
  esac
}

digest_of() { skopeo inspect --format '{{.Digest}}' "dir:$folder/$1"; }

case $1 in
  upload)
    for kind in $KINDS; do
      rm -rf "${folder:?}/$kind"
      # Compressed here once, so that its digest is known before it is uploaded.
      skopeo copy --dest-compress "docker-archive:$folder/$kind.tar" "dir:$folder/$kind"
      found=$(skopeo inspect --format '{{.Architecture}}' "dir:$folder/$kind")
      [ "$found" = "$kind" ] || fail "$kind.tar is for $found."
    done
    for kind in $KINDS; do
      skopeo copy --dest-tls-verify=$tls "dir:$folder/$kind" "docker://$image@$(digest_of $kind)"
    done
    # Not before, because GitHub gives no clear answer about a package that isn't there at all.
    check_is_new
    ;;
  publish)
    check_is_new
    list=socratic-tutor-release-$$
    podman manifest create "$list"
    trap 'podman manifest rm "$list"' EXIT
    for kind in $KINDS; do
      podman manifest add --tls-verify=$tls "$list" "docker://$image@$(digest_of $kind)"
    done
    podman manifest push --tls-verify=$tls --format v2s2 "$list" "docker://$image:$version"
    skopeo inspect --raw --tls-verify=$tls "docker://$image:$version"
    ;;
  *) fail "There is no $1." ;;
esac
