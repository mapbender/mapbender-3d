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

Add the following to `config/routes/attributes.yaml`:

```
mapbender_3dbundle:
    resource:
      path: "@Mapbender3DBundle/Controller/"
      namespace: \Mapbender\Mapbender3DBundle\Controller
    type: attribute
```

## Development - Mapbender

The module is a regular symfony bundle. Its source is in `src-php`. The bundle supplies the ThreeDView element that shows a button (to switch to the 3D view) as well as the iframe to include
the MapComponents application.

The Mapbender layer tree controls which 3D sources are rendered and supplies their settings.
When the bundle is enabled, floatable element configuration forms include an optional
`foreground-in-3d` checkbox next to the anchor, stored as `foregroundIn3d`.
Checked anchored elements remain visible and interactive above the 3D iframe.
Their normal stacking order is restored when the 3D view is closed.
The iframe has no layer configuration editor and starts with an empty layer configuration until
Mapbender sends its sources. Configuration and tileset loading errors are sent to the same-origin
parent and displayed through Mapbender's error notifications. 

### LOD2 Styles

Mapbender sends a `style` object for `lod2` sources. `mappingProperty` and
`buildingIdProperty` are mandatory. `mapValues` maps values of `mappingProperty`
to colors, taken from the source mappings and the instance overrides.

```json
{
	"mappingProperty": "type",
	"buildingIdProperty": "gml_id",
	"defaultColor": "rgb(170, 170, 170)",
	"selectionColor": "rgba(91,154,227,1)",
	"mapValues": {
		"residency": "rgba(208,31,31,0.9)",
		"shop": "rgba(190,180,191,1)",
		"industrial": "rgba(0, 136, 0, 1)", 
        "mailOffice": "rgba(255, 255, 0, 1)" 
	}
}
```

`mapValues` keys match the value of `mappingProperty` exactly and case-sensitively.
Missing, null, or unmatched values use `defaultColor` (opaque gray
`rgba(170,170,170,1)` if omitted). Selected buildings use `selectionColor`
(`rgba(91,154,227,1)` if omitted), based on `buildingIdProperty`.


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
