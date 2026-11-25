# Mapbender 3D Element

Visualise 3D content in the Mapbender framework using MapComponents. This library is currently in development.

## Installation

(in your mapbender installation while the working directory is the application directory)  

while the library is in development and not published on Packagist:
```bash
composer config repositories.mapbender-3d vcs https://github.com/mapbender/mapbender-3d
composer require "mapbender/mapbender-3d":"dev-main"
```

later:
```bash
composer require "mapbender/mapbender-3d"
```

## Development - Mapbender

The module is a regular symfony bundle. Its source is in `src-php`. The bundle supplies the ThreeDView element that shows a button (to switch to the 3D view) as well as the iframe to include
the MapComponents application.

The Mapbender layer tree controls which 3D sources are rendered and supplies their settings.
The iframe has no layer configuration editor and starts with an empty layer configuration until
Mapbender sends its sources. Configuration and tileset loading errors are sent to the same-origin
parent and displayed through Mapbender's error notifications. 

### LOD2 Styles

The viewer accepts a flat `style` object for `lod2` sources. `surfaceProperty`,
`buildingIdProperty`, and `selectionColor` are mandatory; Mapbender must provide
them or its defaults. Every other key defines a color for a property value,
except the reserved legacy alpha fields `selectionAlpha`, `roofAlpha`, and
`wallAlpha`.

```json
{
	"surfaceProperty": "surface",
	"buildingIdProperty": "gml_id",
	"roofColor": "rgba(208,31,31,0.9)",
	"wallColor": "rgba(190,180,191,1)",
	"industrial": "#008800",
	"selectionColor": "rgba(91,154,227,1)"
}
```

Keys match the value of `surfaceProperty` exactly and case-sensitively. In this
example, `surface: "roofColor"` uses the red color; `surface: "roof"` does not.
There is no required `Color` suffix: `surface: "industrial"` uses green.
Missing, null, or unmatched values use opaque gray (`rgba(170,170,170,1)`),
including when no category colors are configured. Selected buildings use
`selectionColor` instead, based on `buildingIdProperty`.

Colors accept CSS RGB/hex values or RGB arrays. Alpha defaults to `1`; embedded
CSS alpha takes precedence over the legacy alpha fields. Invalid colors or
missing mandatory fields reject the configuration through the existing error
notifications. The flat input is normalized into an internal lookup so a future
nested input format can be handled without changing rendering.

This support is viewer-only. Mapbender's configuration UI and source serializer
are unchanged; arbitrary category entries must be supplied in the incoming
style object.

## Development - MapComponents

```bash
npm i # local npm installation (npm i --force might be necessary)
npm run dev # local test with live reload at localhost:5173
npm run build # compiling for the Mapbender library
```

The build output directory is `src-php/Mapbender/Mapbender3DBundle/Resources/public/iframe`. This code should be committed to the repository. 
The mapbender installation where the library is used will use this compiled code in the iframe.

If during testing you want to test the live reload version of the MapComponents application, add the following in your `parameters.yaml`:

`mapbender.3d.iframe_url: http://localhost:5173/`

This will override the default iframe url location.
