# We Swapped the Model, Not the Workflow: Testing GLM 5.2 on a Real Computer Vision Build with Neo's BYOK

Most model comparisons stop at a benchmark table. We wanted something harder to fake. So we took a real machine learning engineering task, handed it to GLM 5.2, and let the model build the whole thing end to end. No toy snippet. A working app.

The twist is how we plugged GLM 5.2 in. We did not change our tools, our agent, or our process. We changed one thing: the underlying model. That is the entire point of the new Bring Your Own Key (BYOK) feature in the Neo VS Code extension. The orchestration layer stays the same. You pick the engine.

This post walks through what we built, how GLM 5.2 handled it, what surprised us, and exactly how you can run the same experiment yourself.

## The Idea Behind BYOK

Agentic coding tools usually lock you into one model. You get whatever the vendor ships, and if you want to try a different model you switch tools and relearn everything.

Neo's Bring Your Own LLM feature breaks that link. The idea is right there in the way Neo frames it: Neo is the engineering layer, and your provider is the model layer. You add your own provider key in Neo settings, choose Anthropic, OpenAI, or OpenRouter, and run Neo tasks using your own model account. Planning, executing, debugging, and iterating all run exactly as before. The only variable that changes is the brain doing the reasoning.

It also means there is no hidden markup, no opaque model billing, and no forced model stack. Your keys, limits, access, and spend stay with your provider. Neo adds no charge on top.

This matters for one simple reason. If you want to honestly evaluate a model, you have to hold everything else constant. BYOK lets you do that. Same prompts, same tools, same task, different model. Whatever changes in the output is the model, not the harness.

So we used BYOK to point Neo at GLM 5.2 and gave it a job that a lot of models quietly fail.

## The Task: Real-Time Object Detection in the Browser

We did not pick a generic CRUD app. We picked a computer vision task, because CV work forces a model to reason across math, performance, browser APIs, and a multi-stage pipeline at the same time. It is the kind of task where shortcuts show up fast.

The brief was a single sentence sketch:

> Build a localhost studio where a user uploads a video or pastes a video URL, runs object detection in the browser on CPU, tracks each object with a stable ID, counts directional line crossings, and turns the results into a plain-language report.

GLM 5.2 turned that sketch into **TrackLab**, a working in-browser CV tracking studio. Here is what shipped:

- **In-browser detection.** TensorFlow.js with COCO-SSD on the `lite_mobilenet_v2` base, running entirely on CPU. No GPU, no CUDA, no Python vision stack. Detection happens in the browser tab.
- **Persistent tracking.** A SORT-style tracker written in pure JavaScript. It matches detections frame to frame using IoU with a centroid-distance fallback, assigns stable track IDs, and ages out tracks after they go missing.
- **Directional line counting.** A draggable virtual line on the canvas. When a tracked object crosses it, the app records the direction using the sign of the cross product and tallies up and down separately.
- **Live HUD and event log.** Processing FPS, active and unique counts, a per-class breakdown, and a timestamped log of enter, cross, and leave events.
- **The AI report layer.** This is where GLM 5.2 also does runtime work. The tracking session gets summarized into structured JSON, sent to GLM 5.2 through OpenRouter, and returned as a readable activity report with overview, counts, crossings, anomalies, peak window, and recommendations.
- **Extras.** A class filter, a heatmap overlay of centroid density, CSV export, and a live cost readout that prices every request against the model's real token rates.

So GLM 5.2 shows up twice in this project. It built the app, and it also powers the report feature inside the app. That second part made the model judge its own output format, which is a nice forcing function for clean design.

## How GLM 5.2 Approached the Build

The thing that stood out was not raw code speed. It was planning.

GLM 5.2 started by writing an actual plan. It researched the COCO-SSD load options, confirmed the OpenRouter API shape, and called out the non-obvious traps before writing a line of application code. Two of those calls were the kind a weaker model misses:

1. **Canvas tainting.** Drawing a cross-origin video onto a canvas taints it and blocks pixel reads, which silently kills detection. GLM 5.2 caught this up front and designed a tiny FastAPI proxy that downloads remote videos and serves them same-origin. The detection pipeline never breaks, and the user never sees why.
2. **The CPU budget.** It chose the lightest detection base, preferred the WASM backend over WebGL for CPU, downscaled the input before inference, and drove the loop with `requestVideoFrameCallback` plus a sample-rate throttle. These are the decisions that keep a browser tab from freezing on a long video.

This lines up with what independent reviewers have reported about GLM 5.2. One write-up that ran it against Kimi K2.7 on a feature-flag service noted that GLM 5.2 "separated itself not through raw coding ability, but through superior planning," and that it surfaced edge cases competitors skipped. We saw the same pattern. The model thinks about the system before it thinks about the syntax.

The architecture it landed on kept the detector and tracker decoupled. The detector exposes a single `detect(videoEl)` call that returns a list of boxes, and the tracker only knows about that interface. That seam means you could swap COCO-SSD for a YOLO model later without touching the tracker. Nobody asked for that. The model designed for it anyway.

## What a Real Build Actually Looks Like

Here is the honest part that most model demos skip. TrackLab was not one clean generation. It was a multi-round engineering session, and the rounds are where GLM 5.2 earned its keep.

After the first working version, we asked for a full code review. GLM 5.2 found and fixed 16 distinct items in one pass: 7 real bugs, 4 new features, and 5 polish changes. Then we kept pushing it with plain-language feedback, the way a real developer talks to a teammate. Each round, it had to re-read its own code, understand what it had built, and change it without breaking the rest. A few moments stood out.

**It caught its own architectural mistake.** Early on, the class filter ran before the tracker, so anything you had not pre-checked was never tracked at all. That is a chicken-and-egg trap: you had to know what was in the video before the app would detect it. When we pushed on it, GLM 5.2 re-architected the flow so every object is always tracked and the filter only controls what gets drawn. It moved the filter from the data path to the view layer. That is a judgment call, not a syntax fix, and it made the whole feature work the way a user expects.

**It found subtle bugs that only bite at runtime.** During a robustness pass it spotted a unit mismatch in the line-counter cooldown, where a value in milliseconds was being compared against a value in seconds, which meant the cooldown never fired and crossings could double-count. It also fixed false crossings caused by stale positions when a track was briefly lost and re-acquired. These are the bugs that pass a build and fail a demo. The model reasoned about time units and tracker state to catch them.

**It improved detection quality on request.** When we asked for better detection, it upgraded the model base from `lite_mobilenet_v2` to `mobilenet_v2`, lowered the confidence threshold so partially hidden objects get caught, raised the max-box cap for busy scenes, and tuned the tracker so IDs survive longer occlusions. It also flagged the tradeoff out loud: the better base is slower on CPU, and here is the dial to tune if your machine struggles. That is the kind of honesty you want from an engineer.

**It thought about performance and UX without being told the how.** Asked to make startup instant, it moved the 2.3 MB TensorFlow.js bundle to a lazy dynamic import and split it into its own chunk, cutting the initial app bundle from about 2,300 KB to 185 KB. Asked to make a feature smarter, it proposed an auto-detecting class filter that populates itself as objects appear in the video, plus a live analysis panel, neither of which was in the brief.

The point is not that the first try was perfect. It was that across a long, messy, feedback-driven build, GLM 5.2 stayed coherent. It remembered its own decisions, fixed real problems, and kept improving the same codebase instead of rewriting it from scratch each round.

## How It Performed

A few honest observations from running the full build through Neo on GLM 5.2.

**Long-horizon work held together.** This was a multi-phase, multi-round build with a backend, a frontend, a CV pipeline, and a report layer, all of which had to agree on shapes and contracts. GLM 5.2 kept the structured summary format consistent across the tracker, the report panel, and the backend prompt. The JSON the frontend builds is the JSON the backend expects, which is the JSON the system prompt describes. That consistency over many edits and a large surface is exactly where a big context window earns its keep.

**It verified its own work.** After each round it ran the production build and checked route counts rather than just declaring success. When a background step once reported done but left files unchanged, it noticed the mismatch, re-applied the edits directly, and confirmed with a fresh build. That habit of checking instead of trusting is what makes an agentic model usable on real code.

**The context window is the real advantage.** GLM 5.2 ships with a roughly one million token context window and a large maximum output. For a multi-file project where the model needs to hold the whole repo in view while it edits, that headroom is the difference between a coherent build and a model that forgets its own decisions halfway through. Reviewers tend to call this out as GLM 5.2's strongest card, and on a project like this it shows.

**The output was thorough, sometimes more than asked.** Across reviews, GLM 5.2 has a reputation for producing implementations that are complete rather than minimal. We saw the polish phase ship things the brief only hinted at, like the heatmap, the searchable model switcher, and graceful empty-state guidance when there is no tracking data yet.

**The cost picture is attractive.** GLM 5.2 is priced far below frontier proprietary models while landing in the same neighborhood on coding benchmarks. Public comparisons put it at strong SWE-bench and Terminal-Bench scores at a fraction of the price of the top closed models. For an agentic workflow that burns a lot of tokens across planning, editing, and verification, that ratio matters more than a single benchmark point.

A fair note on tradeoffs. GLM 5.2 is text-first. If your task is image-heavy and needs native multimodal input, that is a real limitation, and some competitors handle that better. For this project it did not matter, because all the vision runs in the browser and the model only ever reasons over text and structured data. But it is worth knowing before you pick it for your own work.

## The Numbers People Ask About

These come from public GLM 5.2 reviews and comparisons, not from our build, so treat them as context rather than our measurement:

- **Context window:** about 1,000,000 tokens, with a large max output.
- **Coding benchmarks:** strong reported results on SWE-bench Pro and Terminal-Bench, placing it near leading proprietary systems.
- **Planning quality:** rated above Kimi K2.7 in head-to-head architectural tests, with explicit reasoning about tradeoffs.
- **Price:** roughly an order of magnitude cheaper than frontier closed models per token.

The short version. You give up native multimodality and the very last few points of frontier performance. You get a huge context window, genuinely good planning, and a price that makes heavy agentic use practical.

## Try It Yourself: Neo BYOK in Three Steps

This is the part that makes the experiment repeatable. Neo runs as a VS Code and Cursor extension, and the setup is the same three steps Neo documents for any provider:

1. **Add your provider key in Neo settings.** GLM 5.2 is served through OpenRouter, so create an OpenRouter key and add it to Neo.
2. **Choose your provider.** Pick OpenRouter in Neo, then select GLM 5.2 (`z-ai/glm-5.2`) as the model. Neo also supports Anthropic and OpenAI keys directly if you want to compare against those.
3. **Run Neo tasks using your own model account.** Hand Neo a one-sentence sketch like the one we used and let it plan, build, and verify. Then judge the result.

Your agent loop, tools, and prompts do not change. Only the model behind them does, and the billing stays on your own provider account with no markup from Neo.

Because BYOK keeps the orchestration constant, you can swap the model in step 2 and compare like for like. That is the cleanest way to find out which model actually fits your work, instead of trusting a leaderboard.

## What We Took Away

Two things.

First, BYOK changes how you evaluate models. When the harness is fixed, the comparison becomes honest. You stop arguing about whose tool is better and start seeing which model is better at your task.

Second, GLM 5.2 is a genuinely strong engineering model, and its strength is judgment. It plans before it codes, it catches the traps that quietly break CV and browser work, and it holds a large project together across many rounds of fixes and feedback. For the price, that combination is hard to argue with.

TrackLab runs on a plain CPU machine, in a browser tab, with detection, tracking, line counting, and an AI report layer that GLM 5.2 both built and powers. We gave it a short brief and then real feedback, round after round, the way you would work with any good engineer. It planned, built, reviewed its own code, fixed the hard bugs, and shipped. That is the part a benchmark never shows you.

If you want to see how a model handles your kind of work, do not read another benchmark. Swap the engine and watch it build.

---

*TrackLab was built with the Neo VS Code extension running GLM 5.2 through the BYOK feature. Detection and tracking run fully in the browser on CPU using TensorFlow.js. The activity report feature uses GLM 5.2 via OpenRouter and only needs an API key for that one panel.*
