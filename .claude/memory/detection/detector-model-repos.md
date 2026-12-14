---
name: detector-model-repos
description: Which Hugging Face repos the neural detectors must use, and the open licence issue
keywords: [community-forensics, smogy, onnx, huggingface, licence, accuracy, evaluate]
updated: 2026-12-14
---

### Rule / Fact
- Community Forensics must load from `buildborderless/CommunityForensics-DeepfakeDet-ViT` (FP32).
- SMOGY (`onnx-community/SMOGY-Ai-images-detector-ONNX`, int8) is CC BY-NC 4.0, so it is non-commercial only. Replacing it before any commercial use is still an open decision.

### Why
- The `onnx-community` export of Community Forensics is broken: its logits are about 0 for every image.
- Community Forensics needs custom preprocessing (shortest edge → 440, centre-crop 384, CLIP mean/std, then a sigmoid on a single logit). The standard processor gives wrong scores.
- Sanity check on 12 Wikimedia images (6 AI, 6 real): the ensemble got 12/12, Community Forensics alone 75–83%, SMOGY alone 92%. That is far too few images to count as a benchmark.

### How to apply
- Before trusting a new or upgraded model, run `bun run evaluate <dir>` on labelled images, with `ai` or `real` in the file names.
- Model definitions live in `src/lib/detect/model-info.ts`.
