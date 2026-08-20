# Monk's Combat Marker
Display an animated disc behind the token to indicate the current combatant's turn.  You can customise the animation, image that is display, size of the graphic, and speed of the animation.

## Foundry v13/v14

This module requires Foundry v13 or later. It is built on Foundry's native turn-marker system introduced in v13. Per-token marker configuration (image and animation overrides) has moved to the Token Config dialog's Resources tab. The lib-wrapper module is recommended for compatibility.

## Installation
Simply use the install module screen within the FoundryVTT setup

## Usage & Current Features
Display an animated disc behind the token that currently has a turn in the encounter.

![monks-combat-marker](/screenshots/CombatMarker.gif)

You can add a custom image for either friendly combatants or hostile combatants.  And individually set an image for each token.  So if your players want their own design when it's their turn you can easily configure this.

You can also have a different animation for friendly combatants vs hostile combatants, just to add another way to indicate who's turn it is.

Currently the animations available are as follows:
- None, in case you have an image that is already animated.
- Clockwise
- Counter-clockwise
- Pulse
- Fade-In
- Fade-Out

You can also set the size of the underlying image, relative to the original token size, and set the animation speed.

And if you feel like the indicator gets in the way of combat, you can have it disappear once the token makes it's first move.  That way the player has an indication that they have a turn, but aren't distracted by the indicator once they begin to take their turn.

## Monk's Little Details

This feature was previously part of the Monk's Little Details module, but was split out so that the modules were easier to maintain and could concentrate on the function they did best.

## Bug Reporting
Please feel free to contact me on discord if you have any questions or concerns. ironmonk88#4075

## Support

If you feel like being generous, stop by my <a href="https://www.patreon.com/ironmonk">patreon</a>.

Or [![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/R6R7BH5MT)

Not necessary but definitely appreciated.

## License
This Foundry VTT module, writen by Ironmonk, is licensed under [GNU GPLv3.0](https://www.gnu.org/licenses/gpl-3.0.en.html), supplemented by [Commons Clause](https://commonsclause.com/).

This work is licensed under Foundry Virtual Tabletop <a href="https://foundryvtt.com/article/license/">EULA - Limited License Agreement for module development from May 29, 2020.</a>
