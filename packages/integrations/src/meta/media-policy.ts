/**
 * Default Meta media policy (spec §13.7)
 *
 * Limits are deliberately at or below Meta's documented ceilings: publish-time failures are
 * expensive (a partially-posted carousel, a stuck container), so validation errs conservative
 * and is reported to the author before any Graph API call is made (acceptance criterion 3).
 */

import type {
  MediaAsset,
  MediaPolicy,
  MediaPolicyViolation,
  PublishingTargetType,
} from '../core/index.js';
import { MediaPolicyError } from '../core/index.js';

const MB = 1024 * 1024;

interface TargetLimits {
  imageFormats: Set<string>;
  videoFormats: Set<string>;
  imageMaxSize: number;
  videoMaxSize: number;
  minAspectRatio: number; // width / height
  maxAspectRatio: number;
  minWidth?: number;
  minDurationMs?: number;
  maxDurationMs?: number;
}

const IMAGE_FORMATS = new Set(['image/jpeg', 'image/png']);
const VIDEO_FORMATS = new Set(['video/mp4', 'video/quicktime']);

// Facebook Page feed: https://developers.facebook.com/docs/graph-api/reference/page/feed
const FACEBOOK_FEED: TargetLimits = {
  imageFormats: IMAGE_FORMATS,
  videoFormats: VIDEO_FORMATS,
  imageMaxSize: 10 * MB,
  videoMaxSize: 1024 * MB,
  minAspectRatio: 0.4, // 2:5
  maxAspectRatio: 2.5, // 5:2
  minWidth: 200,
  minDurationMs: 1_000,
  maxDurationMs: 4 * 60 * 60 * 1000, // 4 h
};

// Instagram feed image/video: https://developers.facebook.com/docs/instagram-platform/content-publishing
const INSTAGRAM_FEED: TargetLimits = {
  imageFormats: new Set(['image/jpeg']),
  videoFormats: VIDEO_FORMATS,
  imageMaxSize: 8 * MB,
  videoMaxSize: 25 * MB, // conservative: large feed videos should be published as Reels instead
  minAspectRatio: 0.8, // 4:5
  maxAspectRatio: 1.91, // 1.91:1
  minWidth: 320,
  minDurationMs: 3_000,
  maxDurationMs: 60_000,
};

// Same asset-level limits as the feed; the 2-10 item count is enforced by the pipeline, not per-asset.
const INSTAGRAM_CAROUSEL_ITEM: TargetLimits = INSTAGRAM_FEED;

// Instagram Reels: https://developers.facebook.com/docs/instagram-platform/content-publishing#reels
const INSTAGRAM_REEL: TargetLimits = {
  imageFormats: new Set(),
  videoFormats: VIDEO_FORMATS,
  imageMaxSize: 0,
  videoMaxSize: 300 * MB,
  minAspectRatio: 0.01,
  maxAspectRatio: 10,
  minDurationMs: 3_000,
  maxDurationMs: 15 * 60 * 1000, // 15 min
};

const LIMITS: Record<PublishingTargetType, TargetLimits> = {
  facebook_feed: FACEBOOK_FEED,
  instagram_feed: INSTAGRAM_FEED,
  instagram_carousel_item: INSTAGRAM_CAROUSEL_ITEM,
  instagram_reel: INSTAGRAM_REEL,
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export class DefaultMetaMediaPolicy implements MediaPolicy {
  validate(targetType: PublishingTargetType, asset: MediaAsset): MediaPolicyViolation[] {
    const limits = LIMITS[targetType];
    const violations: MediaPolicyViolation[] = [];
    const isImage = asset.mimeType.startsWith('image/');
    const isVideo = asset.mimeType.startsWith('video/');

    if (isImage) {
      if (!limits.imageFormats.has(asset.mimeType)) {
        violations.push({
          code: 'media.unsupported_format',
          params: { mimeType: asset.mimeType, target: targetType },
        });
      }
      if (asset.size > limits.imageMaxSize) {
        violations.push({
          code: 'media.too_large',
          params: { limitMb: Math.floor(limits.imageMaxSize / MB), target: targetType },
        });
      }
    } else if (isVideo) {
      if (!limits.videoFormats.has(asset.mimeType)) {
        violations.push({
          code: 'media.unsupported_format',
          params: { mimeType: asset.mimeType, target: targetType },
        });
      }
      if (asset.size > limits.videoMaxSize) {
        violations.push({
          code: 'media.too_large',
          params: { limitMb: Math.floor(limits.videoMaxSize / MB), target: targetType },
        });
      }
      if (asset.durationMs !== undefined) {
        if (limits.minDurationMs !== undefined && asset.durationMs < limits.minDurationMs) {
          violations.push({
            code: 'media.duration_too_short',
            params: { minSeconds: Math.round(limits.minDurationMs / 1000), target: targetType },
          });
        }
        if (limits.maxDurationMs !== undefined && asset.durationMs > limits.maxDurationMs) {
          violations.push({
            code: 'media.duration_too_long',
            params: { maxSeconds: Math.round(limits.maxDurationMs / 1000), target: targetType },
          });
        }
      }
    } else {
      violations.push({
        code: 'media.unsupported_format',
        params: { mimeType: asset.mimeType, target: targetType },
      });
    }

    if (asset.width !== undefined && asset.height !== undefined && asset.height > 0) {
      const ratio = asset.width / asset.height;
      if (ratio < limits.minAspectRatio || ratio > limits.maxAspectRatio) {
        violations.push({
          code: 'media.aspect_ratio',
          params: {
            ratio: round2(ratio),
            min: round2(limits.minAspectRatio),
            max: round2(limits.maxAspectRatio),
            target: targetType,
          },
        });
      }
      if (limits.minWidth !== undefined && asset.width < limits.minWidth) {
        violations.push({
          code: 'media.dimension_too_small',
          params: { minWidth: limits.minWidth, target: targetType },
        });
      }
    }

    return violations;
  }

  /** Validates and throws `MediaPolicyError` if any violation is found; convenience for callers that don't need partial results. */
  assert(targetType: PublishingTargetType, asset: MediaAsset): void {
    const violations = this.validate(targetType, asset);
    if (violations.length > 0) throw new MediaPolicyError(violations);
  }
}

export const defaultMetaMediaPolicy = new DefaultMetaMediaPolicy();
