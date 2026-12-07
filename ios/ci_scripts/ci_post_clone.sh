#!/bin/sh
# Xcode Cloud runs this right after it clones the repository: the project file isn't checked in, XcodeGen makes it
# from ios/project.yml, so the workflow in App Store Connect can build and send DiamondProtocol to TestFlight.
set -e
brew install xcodegen
cd "$CI_PRIMARY_REPOSITORY_PATH/ios"
xcodegen generate
