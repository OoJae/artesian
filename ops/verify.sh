#!/bin/sh
# Publishes the source of both contracts, to Sourcify and to the Elysium explorer. Safe to run again.
#   sh ops/verify.sh
set -u
cd "$(dirname "$0")/../contracts"
record=../deployments/99901.json
read_() { python3 -c "import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])" "$record" "$1"; }
ARTESIAN=$(read_ artesian)
WELLHEAD=$(read_ wellhead)
HOOKS=$(python3 -c "import json; print('[' + ','.join(json.load(open('data/hooks.json'))) + ']')")
PM=0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1
FACTORY=0x8263E6DA770ee872c48A57E934Fc633f519205ab
WHYPE=0xbA876237B0F021A6c6D852d6c26E107997cC5E81
RPC=https://rpc.elysium.kinetiq.xyz
A_ARGS=$(cast abi-encode 'c(address,address,address,address[])' $PM $FACTORY $WHYPE "$HOOKS")
W_ARGS=$(cast abi-encode 'c(address)' "$ARTESIAN")

one() { # address, contract, arguments
  echo "== $2 at $1"
  forge verify-contract "$1" "$2" --chain 99901 --rpc-url $RPC --constructor-args "$3" --watch --verifier sourcify
  forge verify-contract "$1" "$2" --chain 99901 --rpc-url $RPC --constructor-args "$3" --watch \
    --verifier blockscout --verifier-url https://explorer-api.elysium.kinetiq.xyz/api/
}
one "$ARTESIAN" src/Artesian.sol:Artesian "$A_ARGS"
one "$WELLHEAD" src/Wellhead.sol:Wellhead "$W_ARGS"
echo
echo "https://repo.sourcify.dev/99901/$ARTESIAN"
echo "https://repo.sourcify.dev/99901/$WELLHEAD"
