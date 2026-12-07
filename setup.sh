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

# The Graph.js of the PLDI 2024 artifact (--pldi); --ignore-scripts skips its preinstall "npm i -g typescript", npx tsc builds it
(cd ./pldi/parser && npm install --ignore-scripts && npx tsc)
