(function () {
    const MENU_ACTION = 'color';

    $(document).on('mb.layertree.menuaction.init', function (event, data) {
        if (data.action !== MENU_ACTION) {
            return;
        }
        const source = data.layer.getSource();
        if (!(source instanceof Mapbender.ThreeDTilesSource) || source.options.variant !== 'lod2') {
            return;
        }

        Mapbender.elementRegistry.waitReady('.mb-element-map').then(function (mbMap) {
            const model = mbMap.getModel();
            const $container = data.$actionElement;
            const template = $container.find('.-js-color-template').get(0);

            Object.entries(source.options.style.mappings).forEach(function ([property, mapping]) {
                if (!mapping.toggleable) return;
                const $row = $(template.content.firstElementChild.cloneNode(true));
                const $input = $row.find('.-js-color-input');
                $row.find('.-js-color-label').text(property);
                $input.val(mapping.color);
                $container.append($row);
                mbInitColorPickers($input);

                $input.on('change changeColor', function (event) {
                    const color = event.color ? event.color.toString() : $input.val();
                    if (mapping.color === color) {
                        return;
                    }
                    mapping.color = color;
                    model.triggerSourceChanged_(source);
                });
            });

            if ($container.find('.-js-color-row').length) {
                $container.removeClass('hidden');
            }
        });
    });
})();
