# Third-party notices

## Intelligent UI

The TypeScript compiler and runtime (`compiler/`, `runtime/`), Swift JavaScriptCore engine and data types (`Sources/SwiftUIIntelligence`), SwiftUI views (`Sources/SwiftUIIntelligenceViews`), parity checks (`Sources/SwiftUIIntelligenceChecks`) and demo replies (`tests/demos/`) are adapted from the `intelligent-ui` package in [RayNeoHQ/xiaolei-next#168](https://github.com/RayNeoHQ/xiaolei-next/pull/168), imported from upstream commit `t3/bafa8eeb`.

Copyright (c) 2026 Intelligent UI contributors.

Licensed under the MIT License. The full license text is vendored at [`third_party/IntelligentUI-LICENSE`](third_party/IntelligentUI-LICENSE):

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.

The design follows [OpenAI: How we built Intelligent UI](https://openai.com/index/how-we-built-intelligent-ui/). That article is a design reference, not vendored code.

## Node dependencies

The host/server TypeScript package uses these MIT-licensed dependencies declared in `package.json` / `package-lock.json`:

- `acorn` 8.19.0 — JavaScript parser, Copyright (c) 2012-2022 by various contributors.
- `acorn-jsx` 5.3.2 — JSX parser plugin, Copyright (c) 2012-2017 by Ingvar Stepanyan.
- `quickjs-wasi` 3.6.2 — QuickJS WebAssembly engine package, Copyright (c) 2026 Vercel, Inc.
- `esbuild` 0.28.2 (development only) — bundler, Copyright (c) 2020 Evan Wallace.

Their license texts ship inside each package under `node_modules/` after `npm ci`; those installed files are not committed.

## Apple frameworks

The iOS/macOS targets use Apple system frameworks from the Xcode SDK (SwiftUI, Foundation, JavaScriptCore, Observation, Synchronization, Charts, MapKit, RealityKit, AVFoundation and ImageIO) under Apple's SDK terms. They are not redistributed by this repository.
