import type { ModelInfo } from './types';

/**
 * Detector ensemble. Both run locally via ONNX Runtime (WebAssembly in the
 * browser). They were chosen because they are complementary in testing: each
 * catches generators the other misses, with no false positives on real photos.
 */
export const MODELS: readonly ModelInfo[] = [
  {
    id: 'community-forensics',
    preprocess: 'community-forensics',
    name: 'Community Forensics',
    repo: 'buildborderless/CommunityForensics-DeepfakeDet-ViT',
    dtype: 'fp32',
    sizeMB: 84,
    arch: 'ViT-S/16 · 384px',
    description:
      'CVPR 2025 (Park & Owens). Trained on 2.7M images from 4,803 different generators, so it generalises to unseen models.',
    license: 'MIT',
    url: 'https://huggingface.co/buildborderless/CommunityForensics-DeepfakeDet-ViT',
  },
  {
    id: 'smogy',
    preprocess: 'processor',
    name: 'SMOGY detector',
    repo: 'onnx-community/SMOGY-Ai-images-detector-ONNX',
    dtype: 'int8',
    sizeMB: 93,
    arch: 'Swin-B · 224px',
    description:
      'Swin Transformer fine-tuned on 50k+ balanced photos and artworks, including DALL·E, FLUX, Imagen and Stable Diffusion output.',
    license: 'CC BY-NC 4.0',
    url: 'https://huggingface.co/Smogy/SMOGY-Ai-images-detector',
  },
];
