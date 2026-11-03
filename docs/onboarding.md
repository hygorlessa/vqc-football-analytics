# VQC Football Intelligence — Local Preparation & Onboarding

## Prerequisites

- **Node.js**: >= 20.x (recommended: Node v24 LTS)
- **Package Manager**: `npm`
- **Git**: Git for Windows / Linux
- **Media Tools**: `ffmpeg` and `ffprobe` in system PATH (for local frame extraction)
- **Python**: 3.10+ (if running offline tracking scripts in `scripts/`)

## Environment Setup

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Configure required API keys and credentials:
   - `GEMINI_API_KEY`: API key from Google AI Studio / Vertex AI
   - `GCS_BUCKET`: `gs://analise-de-videos-vqc` (or development bucket)
   - Firebase credentials (service account JSON or emulator config)

## First Run

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Run verification checks**:
   ```bash
   npm run lint
   npm test
   ```
3. **Start the development server**:
   ```bash
   npm run dev
   ```
4. Open your browser at `http://localhost:5173` (or the port specified by Vite/Express).

## Working with AI Agents

When prompting an AI assistant on this repository:
- Point the agent to [AGENTS.md](../AGENTS.md).
- Ensure the agent honors the Zero-Fabrication Invariant and executes `npm test` before concluding code changes.
