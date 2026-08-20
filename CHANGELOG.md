## v13.01

Foundry v13 and v14 compatibility. The module has been rebuilt on top of Foundry's native turn-marker system (added in v13):

- Core now renders and positions the marker; the module extends it with per-disposition marker images and animations, marker scale, fade in/out animations, and remove-marker-on-move.
- All existing world settings and per-token flags keep working. Per-token marker *image/animation* overrides are now configured through Foundry's own Turn Marker fields (Token Config → Resources); legacy module flags remain honored.
- The module's five animations (clockwise, counterclockwise, pulse, fade in, fade out) are registered with core and can also be selected in Foundry's combat tracker settings.
- Fixed a bug where libWrapper patches were registered under the wrong module id.
- Foundry v12 is no longer supported by this release; use 12.01 for v12.

# version 12.01

v12 Compatibility

# version 11.05

Maybe fixed issue with disappearing combat markers

# version 11.04

Fixed issue with webm animation files being used as a marker image.

# version 11.03

Polish translations, thank you nexusmrsep

# version 11.02

Fixed issue when a token has been deleted and the combatant still exists.

Added chinese language translations.

# version 11.01

Added support for v11.

Added option to have pictures and animation for neutral tokens.

Adjusted the highlght scale to better match tokens that have a smaller scaling.

Changed animation speed to be per client rather than per world.  So you can set the speed that works better for you.

# version 10.1

Initial Release, split from Monk's Little Details