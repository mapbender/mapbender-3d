class ThreeDTilesSourceLayer extends Mapbender.SourceLayer {

    constructor(definition, source, parent) {
        super(definition, source, parent);
    }

    hasBounds() {
        return false;
    }

    getBounds(projCode, inheritFromParent) {
        return null;
    }

    intersectsExtent(extent, srsName) {
        return true;
    }

    supportsProjection(srsName) {
        return true;
    }

    getLegend(forPrint) {
        return null;
    }

    getSupportedMenuOptions() {
        const options = super.getSupportedMenuOptions();
        options.push('color');
        return options;
    }
}


window.Mapbender = Mapbender || {};
window.Mapbender.ThreeDTilesSourceLayer = ThreeDTilesSourceLayer;
Mapbender.SourceLayer.typeMap['3dtiles'] = ThreeDTilesSourceLayer;
