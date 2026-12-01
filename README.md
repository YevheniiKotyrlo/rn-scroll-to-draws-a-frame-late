# ScrollView.scrollTo draws its new offset a frame late on Android

React Native 0.90.0-nightly-20261201-13d48c3d8, from the [React Native reproducer template](https://github.com/react-native-community/reproducer-react-native). `App.tsx` renders four 150x150 boxes, each a column (or a row) of solid blocks the size of the box, in six colours:

1. `translated`: a clipped View whose column moves by a `transform` the step's state sets;
2. `scrollTo, indicator hidden`: a ScrollView with `showsVerticalScrollIndicator={false}`;
3. `scrollTo, indicator shown`: a ScrollView with its vertical indicator shown;
4. `horizontal scrollTo`: a horizontal ScrollView with `showsHorizontalScrollIndicator={false}`.

"Start" runs 12 steps 500 ms apart. Each step calls `scrollTo({ y: step * 150, animated: false })` (`x` for the horizontal one) on the three ScrollViews and then sets the state that moves the translated box by the same 150, so all four boxes show the next block.

## Steps

By hand, on an Android device:

1. Build and install the release APK: `cd ReproducerApp && yarn install && cd android && ./gradlew assembleRelease && adb install -r app/build/outputs/apk/release/app-release.apk`.
2. Start a screen recording (`adb shell screenrecord /sdcard/steps.mp4`), open the app, tap "Start", and stop the recording after the 12th step.
3. Step through the recording frame by frame (`adb pull /sdcard/steps.mp4`, then any player that steps frames). Expected: at each step, all four boxes change colour in the same frame. Seen: the translated box changes first, and the three ScrollViews show the new block in a later frame.

Scripted: `./reproduce.sh`, with one Android device attached and `ffmpeg` and `ffprobe` on `PATH`, builds and installs the app, records the screen at half its size while the app runs the 12 steps, and reads the colour at the centre of each box in every recorded frame (`check-frames.mjs`). For each step it prints which recorded frame first shows each ScrollView at the step's block, counted from the frame the translated box first shows it. It exits 1 while a ScrollView shows a step in a later frame than the translated box, 0 once none does, and 2 when a step fails or the recording does not show every step. The recording lands in `scroll-to-frames.mp4`. `node --test verdict.test.mjs` runs the verdict over made-up recordings in each state.
