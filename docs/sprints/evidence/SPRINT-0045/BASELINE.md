# Mobile editor baseline · December 14, 2026

[Plan and acceptance tests](../../SPRINT-0045.md) · [Device matrix for the release candidate](../SPRINT-0044/REVIEW.md#physical-iphone-matrix)

**Planning evidence from `ab9ee50`.** At the December 14 recheck, Firebase staging still routed 100% to `sendmynotes-staging-build-2026-12-15-001` from `f12a62b`. Review-only flags, supplier test mode and manual release remained set. The publishable key was in test mode. The server key was a secret reference. Outbound follow-up, reminder and post-purchase delivery were off. No physical iPhone was available in this session. The earlier screenshot establishes an editor view only. No cell was marked passed.

## Cover lettering

The [diagnostic](baseline.cjs) renders the same outlines as the app, adding transparent measuring space around the canvas to detect clipping. It inspects nonzero alpha on all four sides for three treatments, four synthetic strings and two dimensions. The clearance target is 75 px, equivalent to ¼ inch at 300 ppi. It applies to important artwork such as lettering. Backgrounds may extend to the edge. See [supplier specifications](https://www.handwrytten.com/resources/card-design-specifications/) and [project supplier evidence](../../../proposals/2026-11-30-group-sender/supplier.md).

| Treatment | Portrait cases under 75 px | Landscape cases under 75 px | Smallest top clearance in portrait / landscape |
|---|---:|---:|---:|
| Classic serif | 2 of 4 | 0 of 4 | 43 / 100 px |
| Gentle arch | 3 of 4 | 3 of 4 | −20 / 32 px |
| Playful stack | 3 of 4 | 0 of 4 | 60 / 98 px |

Eleven of 24 rendered examples crossed the guide. The two three-line portrait arches exceeded the canvas by 20 px. A two-line arched THANK / YOU reached 5 px in portrait and 38 px in landscape. The fixtures include combinations unavailable through the current single-line default. This is an offline renderer measurement. There is no inference about customer orders or supplier print defects.

## Landscape inputs

| Existing source | Pixels | Predicted ppi at landscape Fill, 1× |
|---|---:|---:|
| Botanical and Birthday Balloons | 896 × 1200 | 163 |
| Misty Pines, Laurel Wreath, Olive & eucalyptus, Ivory garden florals and Botanical arch | 1275 × 1650 | 232 |
| Garden roses | 1250 × 1750 | 227 |

All eight are portrait. Calculations use the [worker’s scale and rounding](../../../../lib/wedding/artwork-worker-source.ts) on the checked-in file dimensions. They describe scaling and cropping, not a physical print. Recompose the four defaults at native landscape size before enabling automatic swaps. Include the other four in the next review.

## Reproduce locally

Run from the repository root with installed dependencies. The script uses synthetic text, bundled fonts, Sharp and local preset metadata. It does not access cloud storage, payment or fulfillment.

```sh
node --require ./tests/support/deny-external-network.cjs --import tsx docs/sprints/evidence/SPRINT-0045/baseline.cjs
```

Add `--require-safe` after the script name to enforce the threshold. That check should fail on the baseline and pass after the renderer fix. Follow with independent worker-output checks before release.
