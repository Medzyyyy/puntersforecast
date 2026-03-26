#!/usr/bin/env bash
set -e

# PuntersForecast — Mobile Build Script
# Builds the web app with the production API URL then syncs into the Android project.
#
# Usage:
#   bash build-mobile.sh
#
# Prerequisites:
#   - Set PRODUCTION_URL below to your deployed Replit app URL
#   - Run once to generate the android/ folder, then open it in Android Studio

PRODUCTION_URL="${PRODUCTION_URL:-https://puntersforecast.replit.app}"

echo ""
echo "Building PuntersForecast for Android..."
echo "API base URL: $PRODUCTION_URL"
echo ""

# Build the web app pointing to the production backend
VITE_API_BASE_URL="$PRODUCTION_URL" npx vite build

# Sync web assets into the android/ project
npx cap sync android

echo ""
echo "Build complete."
echo "Open the android/ folder in Android Studio to generate your APK."
echo ""
