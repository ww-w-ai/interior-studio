# Fit and performance checks

Track the two reference faces, drawing revision and units of every critical dimension.
Resolve a recess from the finished opening. Distinguish body depth, front, fillers, clear knee
space and local hardware projections. Check side panels, toe kicks, skirting around corners,
shelf lips, the back and the path of every moving part at intermediate positions. Compare
open and closed views. Verify intersections numerically before claiming collision clearance.
Record estimated values separately from measured ones. A render cannot certify construction.

For connected models give shared walls and openings one owner. Compare both sides in plan
and in a walkthrough. Keep lights in world coordinates across room boundaries. Test a round
trip with the same camera and light state. The bundled room viewer handles rooms individually.
Use one finish ID per confirmed product. Check grain direction, concealed faces exposed by
motion and linked material slots. Distinguish individual preview choices from committed edits.

## Viewer baseline
The bundled example caps display area at 1,250,000 pixels and pixel ratio at 1.25. It updates
shadows after scene edits. Keep pointer release independent of render quality. PNG capture
uses its own dimensions. Test first frame and ready time separately, input delay, door and
light toggles, viewport resize, capture failure and WebGL recovery. Distinguish emulation and
physical devices. Record actual buffer sizes, never infer FPS from them.

## Experiments
Profile before changing defaults. Compare fixed-camera results against exhaustive picking when
testing [BVH](https://github.com/gkjohnson/three-mesh-bvh). Refit after geometry changes.
Check [diffuse probes](https://threejs.org/docs/pages/LightProbe.html) for light leaks at doors.
For imported assets measure decoder plus transfer cost of [Draco](https://threejs.org/docs/pages/DRACOLoader.html)
or [Meshopt](https://github.com/zeux/meshoptimizer) and test [KTX2](https://threejs.org/docs/pages/KTX2Loader.html)
on the device. Preserve offline operation. Try [workers](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers)
for measured CPU bottlenecks. Reject stale results after room changes. Change one variable per run.
