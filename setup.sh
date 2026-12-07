#!/bin/bash

# Check if node is installed
if which node > /dev/null; then
    echo "[INFO] Node is installed with version: $(node -v)."
else
    echo "[ERROR] Node is not installed. Please install node first."
    exit 1
fi

# Check if python3 is installed
if which python3 > /dev/null; then
    echo "[INFO] Python3 is installed."
else
    echo "[ERROR] Python3 is not installed. Please install python3 first."
    exit 1
fi

# Python dependencies
pip3 install -r ./requirements.txt

# Install npm dependencies and compile typescript code
(cd ./parser && npm install && npx tsc)

# The Graph.js of the PLDI 2024 artifact (--pldi). Its preinstall installs the latest TypeScript globally, which was
# 5.4.2 when the artifact's image was built (2024-03-12): --ignore-scripts skips it, and TypeScript 5.4.2 builds
# parser/built the same, byte for byte, as in the image
(cd ./pldi/parser && npm install --ignore-scripts && npx -y -p typescript@5.4.2 tsc)
