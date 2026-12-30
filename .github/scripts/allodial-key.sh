# Puts the checkout of Allodial Key, in allodial-key/, beside this repository, builds the curve its app loads, and says where its
# `host` folder is.
set -e
mv allodial-key ../Allodial-Key
cd ../Allodial-Key
git submodule update --init --recursive --depth 1 components/libwally-core/upstream
bash host/curve/build.sh
echo "ALLODIAL_KEY=$PWD/host" >> "$GITHUB_ENV"
