## Builder
FROM node:24.13.1-alpine AS builder

WORKDIR /src

COPY .npmrc package.json package-lock.json /src/
# The cache mount keeps npm's downloads on the build host between builds.
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . /src/
ENV NODE_OPTIONS=--max_old_space_size=4096
# The hub that may frame the client (src/app/hub/hubBridge.ts): a space-separated list of origins
# and one optional regular expression for its pull-request previews. Both empty: no hub, and the
# client may be framed by itself only. The web build and the nginx config get the same two.
ARG HUB_ORIGINS=""
ARG HUB_PREVIEW_PATTERN=""
# The commit being built, for version.json and the app's reload offer: .git is not copied in
# (.dockerignore). Empty: the build's commit is unknown, and the app never offers a reload.
ARG IRIS_COMMIT=""
RUN VITE_HUB_ORIGINS="$HUB_ORIGINS" VITE_HUB_PREVIEW_PATTERN="$HUB_PREVIEW_PATTERN" IRIS_COMMIT="$IRIS_COMMIT" npm run build \
  && node scripts/nginx-conf.js docker-nginx.conf nginx.conf


## Checks: types, lint, formatting and unit tests, on the builder's node_modules, so CI needs no
## `npm ci` of its own. CI builds this target before the image (`--target check`); it produces
## nothing.
FROM builder AS check

RUN npm run typecheck && npm run lint && npm test


## Android: everything the Android project takes from Node, made from the same build and the same
## node_modules as the web image. CI exports it (`--target android --output type=local`) over a
## checkout, and Gradle then runs with no Node, npm ci or Capacitor CLI of its own.
FROM builder AS android-sync

RUN node scripts/mobile-bundle.js && npx cap sync android

FROM scratch AS android

# The mobile bundle and Capacitor's generated config, as `cap sync` lays them out.
COPY --from=android-sync /src/mobile/android/app/src/main/assets /mobile/android/app/src/main/assets
COPY --from=android-sync /src/mobile/android/capacitor-cordova-android-plugins /mobile/android/capacitor-cordova-android-plugins
COPY --from=android-sync /src/mobile/android/capacitor.settings.gradle /mobile/android/capacitor.settings.gradle
COPY --from=android-sync /src/mobile/android/app/capacitor.build.gradle /mobile/android/app/capacitor.build.gradle
# The Android libraries of Capacitor and its plugins, which capacitor.settings.gradle includes.
COPY --from=android-sync /src/node_modules/@capacitor /node_modules/@capacitor


## App
FROM nginx:1.31.8-alpine

COPY --from=builder /src/dist /app
COPY --from=builder /src/nginx.conf /etc/nginx/conf.d/default.conf

RUN rm -rf /usr/share/nginx/html \
  && ln -s /app /usr/share/nginx/html
