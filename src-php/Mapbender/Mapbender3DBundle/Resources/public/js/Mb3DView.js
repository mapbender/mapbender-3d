(function ($) {
    'use strict';

    const CHANNEL = 'mb-3dview';
    const LAYERTREE_UPDATE_DEBOUNCE_MS = 10;
    const MESSAGE_TYPES = {
        INIT_VIEW: 'initView',
        REQUEST_VIEW: 'requestView',
        READY: 'ready',
        VIEW_CHANGED: 'viewChanged',
        EXIT_3D: "exit3d",
        UPDATE_LAYERTREE: "updateLayerTree",
        UPDATE_FEATUREINFO_STATE: "updateFeatureInfoState",
        FEATURE_INFO_DISMISS: "featureInfoDismiss",
        FEATURE_INFO: "featureInfo",
        ERROR: "error",
        PRINT_PREVIEW_UPDATE: "printPreviewUpdate",
        PRINT_PREVIEW_END: "printPreviewEnd",
        PRINT_REQUEST: "printRequest",
        PRINT_PREVIEW_CHANGED: "printPreviewChanged",
        PRINT_RESULT: "printResult",
        PRINT_ERROR: "printError",
        RULER_ACTIVATE: "rulerActivate",
        RULER_DEACTIVATE: "rulerDeactivate",
        RULER_TEXT_UPDATE: "rulerTextUpdate",
        COORDINATES_UTILITY_ACTIVATE: "coordinatesUtilityActivate",
        COORDINATES_UTILITY_DEACTIVATE: "coordinatesUtilityDeactivate",
        COORDINATES_UTILITY_MAP_CLICK: "coordinatesUtilityMapClick"
    };

    class Mb3DView extends MapbenderElement {
        constructor(configuration, $element) {
            super(configuration, $element);
            this.mbMap = null;
            this.$toggle = null;
            this.$panel = null;
            this.$frame = null;
            this.frameInitialised = false;
            this.isActive = false;
            this.last3dView = null;
            this.applyOnNext3dView = false;
            this.closeSyncTimer = null;
            this.layertreeUpdateTimer = null;
            this.mapViewChangeProxy = null;
            this.mapSourceChangeProxy = null;
            this.messageProxy = null;
            this.printPreviewActive = false;
            this.pendingPrint = null;
            this.resendLayertreeOn = [
                'mbmapsourceadded',
                'mbmapsourcechanged',
                'mbmapsourceremoved',
                'mbmapsourcelayersreordered',
                'mbmapsourcesreordered',
                'mbmapsourcelayerremoved'
            ].join(' ');

            Mapbender.elementRegistry.waitReady('.mb-element-map').then(
                (mbMap) => this._setup(mbMap)
            );
        }

        _setup(mbMap) {
            this.mbMap = mbMap;
            this.$toggle = this.$element.find('.mb-3dview-toggle');
            this.$panel = this.$element.find('.mb-3dview-panel');
            this.$frame = this.$element.find('.mb-3dview-frame');

            this.$toggle.text(this.options.buttonLabel || '3D');
            this.$toggle.on('click', this._toggle.bind(this));

            this.messageProxy = this._handleFrameMessage.bind(this);
            window.addEventListener('message', this.messageProxy);

            Mapbender.elementRegistry.waitReady('.mb-element-printclient', true).then((printElement) => {
                this.printElement = printElement;
            }, () => {});

            Mapbender.elementRegistry.markReady(this);
        }

        _destroy() {
            if (this.pendingPrint) {
                this.pendingPrint.reject(new Error('3D view was destroyed during printing.'));
            }
            if (this.mbMap && this.mapViewChangeProxy) {
                this.mbMap.element.off('mbmapviewchanged', this.mapViewChangeProxy);
            }
            if (this.messageProxy) {
                window.removeEventListener('message', this.messageProxy);
            }
            if (this.closeSyncTimer) {
                window.clearTimeout(this.closeSyncTimer);
            }
            this._cancelPendingLayertreeUpdate();
        }

        _toggle() {
            if (this.isActive) {
                this.deactivate();
            } else {
                this.activate();
            }
        }

        activate() {
            if (this.isActive) {
                return;
            }
            this.isActive = true;
            this.$toggle.attr('aria-pressed', 'true').addClass('is-active');
            this.$panel.removeClass('-hidden');
            this.$toggle.addClass("hidden");
            this._addListeners();
            this.mbMap.model.updateDisplayMode('3d');

            if (!this.frameInitialised) {
                this.$frame.attr('src', this.options.iframeUrl);
            } else {
                this._sendInitView();
            }

            // measuring works very different in 2D and 3D, so we reset the ruler when switching to 3D
            $(document).trigger('mapbender.ruler.reset');
        }

        _close() {
            this.isActive = false;
            this.$toggle.attr('aria-pressed', 'false').removeClass('is-active');
            this.$panel.addClass('-hidden');
            this.$toggle.removeClass('hidden');

            this.mbMap.model.updateDisplayMode('ol');
            // Drop the hidden 3D frame's screen-space state; it would otherwise report stale centers on return.
            if (this.frameInitialised) {
                this._postToFrame(MESSAGE_TYPES.PRINT_PREVIEW_END, {});
            }
            this._removeListeners();
            $(document).trigger('mapbender.ruler.reset');
        }

        deactivate() {
            if (!this.isActive) {
                return;
            }
            this._request3dViewForCloseSync();
            this._close();
        }

        /**
         * Returns the shared screenshot, or [] if another source already requested it.
         */
        async doPrint() {
            if (this.pendingPrint) {
                return [];
            }
            if (!this.isActive || !this.frameInitialised || !this.$frame?.get(0)?.contentWindow) {
                throw new Error('3D view is not ready for printing.');
            }

            const requestId = window.crypto.randomUUID();
            try {
                return await new Promise((resolve, reject) => {
                    this.pendingPrint = {requestId, resolve, reject};
                    this._postToFrame(MESSAGE_TYPES.PRINT_REQUEST, {requestId});
                });
            } finally {
                this.pendingPrint = null;
            }
        }

        _addListeners() {
            this.mapSourceChangeProxy = this._scheduleLayertreeUpdate.bind(this);
            this.mbMap.element.on(this.resendLayertreeOn, this.mapSourceChangeProxy);

            this.mapViewChangeProxy = this._handleMapViewChanged.bind(this);
            this.mbMap.element.on('mbmapviewchanged', this.mapViewChangeProxy);
            this.activateFeatureInfoProxy = (event, data) => {
                this.onFeatureInfoCallback = data.callback;
                this._postToFrame(MESSAGE_TYPES.UPDATE_FEATUREINFO_STATE, true);
            };
            $(document).on('mapbender.featureinfo.activate', this.activateFeatureInfoProxy);
            this.deActivateFeatureInfoProxy = (event, data) => {
                this.onFeatureInfoCallback = null;
                this._postToFrame(MESSAGE_TYPES.UPDATE_FEATUREINFO_STATE, false);
            };
            $(document).on('mapbender.featureinfo.deactivate', this.deActivateFeatureInfoProxy);
            this.dismissFeatureInfoProxy = () => this._postToFrame(MESSAGE_TYPES.FEATURE_INFO_DISMISS);
            $(document).on('mapbender.featureinfo.dismiss', this.dismissFeatureInfoProxy);

            this.activatePrintPreviewProxy = (event, data) => {
                this.printPreviewActive = true;
                this._postToFrame(MESSAGE_TYPES.PRINT_PREVIEW_UPDATE, this._withPrintCenter(data));
            };
            $(document).on('mapbender.print.activateSelection', this.activatePrintPreviewProxy);
            this.deactivatePrintPreviewProxy = () => {
                this.printPreviewActive = false;
                this._postToFrame(MESSAGE_TYPES.PRINT_PREVIEW_END);
            };
            $(document).on('mapbender.print.deactivateSelection', this.deactivatePrintPreviewProxy);
            this.updatePrintPreviewProxy = (event, data) => {
                if (this.printPreviewActive && event.target !== this.$element[0]) {
                    this._postToFrame(MESSAGE_TYPES.PRINT_PREVIEW_UPDATE, this._withPrintCenter(data));
                }
            };
            $(document).on(
                'mapbender.print.settingsChanged mapbender.print.templateSizeChanged',
                this.updatePrintPreviewProxy
            );

            this.deActivateRulerProxy = (event, data) => this._postToFrame(MESSAGE_TYPES.RULER_DEACTIVATE);
            $(document).on('mapbender.ruler.deactivate', this.deActivateRulerProxy);
            this.activateRulerProxy = (event, data) => this._postToFrame(MESSAGE_TYPES.RULER_ACTIVATE, data);
            $(document).on('mapbender.ruler.activate', this.activateRulerProxy);
            this.activateCoordinatesUtilityProxy = () => this._postToFrame(MESSAGE_TYPES.COORDINATES_UTILITY_ACTIVATE);
            $(document).on('mapbender.coordinatesutility.activate', this.activateCoordinatesUtilityProxy);
            this.deactivateCoordinatesUtilityProxy = () => this._postToFrame(MESSAGE_TYPES.COORDINATES_UTILITY_DEACTIVATE);
            $(document).on('mapbender.coordinatesutility.deactivate', this.deactivateCoordinatesUtilityProxy);
        }

        _removeListeners() {
            if (this.mapSourceChangeProxy) {
                this.mbMap.element.off(this.resendLayertreeOn, this.mapSourceChangeProxy);
            }
            this._cancelPendingLayertreeUpdate();
            if (this.mapViewChangeProxy) {
                this.mbMap.element.off('mbmapviewchanged', this.mapViewChangeProxy);
            }
            if (this.activateFeatureInfoProxy) {
                $(document).off('mapbender.featureinfo.activate', this.activateFeatureInfoProxy);
            }
            if (this.deActivateFeatureInfoProxy) {
                $(document).off('mapbender.featureinfo.deactivate', this.deActivateFeatureInfoProxy);
            }
            if (this.dismissFeatureInfoProxy) {
                $(document).off('mapbender.featureinfo.dismiss', this.dismissFeatureInfoProxy);
            }
            if (this.activatePrintPreviewProxy) {
                $(document).off('mapbender.print.activateSelection', this.activatePrintPreviewProxy);
            }
            if (this.deactivatePrintPreviewProxy) {
                $(document).off('mapbender.print.deactivateSelection', this.deactivatePrintPreviewProxy);
            }
            if (this.updatePrintPreviewProxy) {
                $(document).off(
                    'mapbender.print.settingsChanged mapbender.print.templateSizeChanged',
                    this.updatePrintPreviewProxy
                );
            }
            if (this.deActivateRulerProxy) {
                $(document).off('mapbender.ruler.deactivate', this.deActivateRulerProxy);
            }
            if (this.activateRulerProxy) {
                $(document).off('mapbender.ruler.activate', this.activateRulerProxy);
            }
            if (this.activateCoordinatesUtilityProxy) {
                $(document).off('mapbender.coordinatesutility.activate', this.activateCoordinatesUtilityProxy);
            }
            if (this.deactivateCoordinatesUtilityProxy) {
                $(document).off('mapbender.coordinatesutility.deactivate', this.deactivateCoordinatesUtilityProxy);
            }
            this.printPreviewActive = false;
        }

        // The 3D frame must start on the 2D print frame, not on its own last screen position.
        _withPrintCenter(settings) {
            const feature = this.printElement && this.printElement.feature;
            if (!settings || !feature) {
                return settings;
            }
            const model = this.mbMap.model;
            const center = model.getFeatureCenter(feature);
            const center84 = Mapbender.mapEngine.transformCoordinate(
                {x: center[0], y: center[1]},
                model.getCurrentProjectionCode(),
                'EPSG:4326'
            );
            return {...settings, center: [center84.x, center84.y]};
        }

        _handleFrameLoad() {
            this.frameInitialised = true;
        }

        _handleMapViewChanged() {
            if (!this.isActive || !this.frameInitialised) {
                return;
            }
            this._postToFrame(MESSAGE_TYPES.INIT_VIEW, this._collect2dViewFor3d());
        }

        _handleFrameMessage(event) {
            if (event.origin !== window.location.origin) {
                return;
            }
            if (event.source !== this.$frame.get(0).contentWindow) {
                return;
            }

            var data = event.data || {};
            if (data.channel !== CHANNEL || !data.type) {
                return;
            }

            console.log('[Mapbender 3DView] Received iframe message:', data.type, data.payload);

            if (data.type === MESSAGE_TYPES.ERROR) {
                const payload = data.payload;
                if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
                    typeof payload.message !== 'string' || !payload.message.trim() ||
                    (payload.layerId !== undefined && typeof payload.layerId !== 'string') ||
                    (payload.layerName !== undefined && typeof payload.layerName !== 'string')) {
                    return;
                }
                const layer = payload.layerName || payload.layerId;
                Mapbender.error(layer ? `3D (${ layer }): ${ payload.message }` : `3D: ${ payload.message }`);
                return;
            }

            if (data.type === MESSAGE_TYPES.READY && this.isActive) {
                this.frameInitialised = true;
                this._sendInitView();
            }

            if (!this.frameInitialised) {
                return;
            }

            if (data.type === MESSAGE_TYPES.PRINT_PREVIEW_CHANGED) {
                if (this.isActive && this.printPreviewActive) {
                    this.$element.trigger('mapbender.print.settingsChanged', data.payload);
                }
                return;
            }

            if (data.type === MESSAGE_TYPES.PRINT_RESULT || data.type === MESSAGE_TYPES.PRINT_ERROR) {
                const payload = data.payload;
                if (!this.pendingPrint || payload?.requestId !== this.pendingPrint.requestId) {
                    return;
                }
                if (data.type === MESSAGE_TYPES.PRINT_ERROR) {
                    this.pendingPrint.reject(new Error(payload.message || '3D printing failed.'));
                } else if (typeof payload.image !== 'string' || !payload.image) {
                    this.pendingPrint.reject(new Error('3D print response is missing an image.'));
                } else {
                    this.pendingPrint.resolve(payload.image);
                }
                return;
            }

            if (data.type === MESSAGE_TYPES.EXIT_3D) {
                if (data.payload) {
                    this._apply3dViewTo2d(data.payload);
                }
                this._closeFromIframeSwitch();
                return;
            }

            if (data.type === MESSAGE_TYPES.VIEW_CHANGED && data.payload) {
                this.last3dView = data.payload;
                if (this.applyOnNext3dView) {
                    this.applyOnNext3dView = false;
                    if (this.closeSyncTimer) {
                        window.clearTimeout(this.closeSyncTimer);
                        this.closeSyncTimer = null;
                    }
                    this._apply3dViewTo2d(this.last3dView);
                }
            }

            if (data.type === MESSAGE_TYPES.FEATURE_INFO && this.onFeatureInfoCallback) {
                const payload = data.payload;
                const coordsTransformed = Mapbender.mapEngine.transformCoordinate({
                    x: payload.click[0],
                    y: payload.click[1]
                }, 'EPSG:4326', this.mbMap.model.getCurrentProjectionCode());

                const info = payload.info;
                const sourceId = info.layer_id;
                const properties = info.properties;
                const sourceElement = Mapbender.Model.getSourceById(sourceId);
                sourceElement.cacheFeatureInfo(coordsTransformed, properties);

                this.onFeatureInfoCallback(coordsTransformed.x, coordsTransformed.y);
            }

            if (data.type === MESSAGE_TYPES.RULER_TEXT_UPDATE) {
                if (this.isActive) {
                    this.$element.trigger('mapbender.ruler.updateExternalText', data.payload);
                }
                return;
            }

            if (data.type === MESSAGE_TYPES.COORDINATES_UTILITY_MAP_CLICK) {
                if (this.isActive) {
                    this.$element.trigger('mapbender.coordinatesutility.onmapclick', data.payload);
                }
                return;
            }

        }

        _closeFromIframeSwitch() {
            this.applyOnNext3dView = false;
            if (this.closeSyncTimer) {
                window.clearTimeout(this.closeSyncTimer);
                this.closeSyncTimer = null;
            }
            this._close();
        }

        _request3dViewForCloseSync() {
            if (!this.frameInitialised) {
                return;
            }
            this.applyOnNext3dView = true;
            this._postToFrame(MESSAGE_TYPES.REQUEST_VIEW, {});

            if (this.closeSyncTimer) {
                window.clearTimeout(this.closeSyncTimer);
            }
            this.closeSyncTimer = window.setTimeout(() => {
                this.applyOnNext3dView = false;
                if (this.last3dView) {
                    this._apply3dViewTo2d(this.last3dView);
                }
            }, 700);
        }

        _sendInitView() {
            this._postToFrame(MESSAGE_TYPES.INIT_VIEW, this._collect2dViewFor3d());
            this._postLayertree();
            Mapbender.elementRegistry.waitReady('.mb-element-featureinfo', true).then((fi) => {
                this._postToFrame(MESSAGE_TYPES.UPDATE_FEATUREINFO_STATE, fi.isActive);
                if (fi.isActive) {
                    this.onFeatureInfoCallback = (x, y) => fi._triggerFeatureInfo(x, y);
                }
            });

            Mapbender.elementRegistry.waitReady('.mb-element-printclient', true).then((printElement) => {
                if (printElement.selectionActive) {
                    this.activatePrintPreviewProxy(null, printElement.getPrintPreviewSettings());
                } else {
                    this._postToFrame(MESSAGE_TYPES.PRINT_PREVIEW_END, {});
                }
            });

            Mapbender.elementRegistry.waitReady('.mb-element-ruler', true).then((rulerElement) => {
                if (rulerElement.isActive()) {
                    this._postToFrame(MESSAGE_TYPES.RULER_ACTIVATE, rulerElement.options);
                } else {
                    this._postToFrame(MESSAGE_TYPES.RULER_DEACTIVATE, {});
                }
            });

            Mapbender.elementRegistry.waitReady('.mb-element-coordinatesutility', true).then((element) => {
                this._postToFrame(element.isActive()
                    ? MESSAGE_TYPES.COORDINATES_UTILITY_ACTIVATE
                    : MESSAGE_TYPES.COORDINATES_UTILITY_DEACTIVATE);
            });
        }

        _postLayertree() {
            const layertree = this._getLayertreePayload();
            ;
            this._postToFrame(MESSAGE_TYPES.UPDATE_LAYERTREE, layertree);
        }

        _scheduleLayertreeUpdate() {
            this._cancelPendingLayertreeUpdate();
            this.layertreeUpdateTimer = window.setTimeout(() => {
                this.layertreeUpdateTimer = null;
                this._postLayertree();
            }, LAYERTREE_UPDATE_DEBOUNCE_MS);
        }

        _cancelPendingLayertreeUpdate() {
            if (this.layertreeUpdateTimer) {
                window.clearTimeout(this.layertreeUpdateTimer);
                this.layertreeUpdateTimer = null;
            }
        }

        _getLayertreePayload() {
            return Mapbender.Model.sourceTree.map((source) => {
                if (!source.getSelected()) return null;
                if (!source.supportsMode('3d')) return null;
                return source.toJSON('3d');
            }).filter((source) => source !== null);
        }

        _collect2dViewFor3d() {
            if (!this.mbMap || !this.mbMap.model) {
                return null;
            }

            var model = this.mbMap.model;
            var viewParams = model.getCurrentViewParams();
            var centerWgs84 = Mapbender.mapEngine.transformCoordinate({
                x: viewParams.center[0],
                y: viewParams.center[1]
            }, viewParams.srsName, 'EPSG:4326');

            return {
                center: [centerWgs84.x, centerWgs84.y],
                zoom: this._scaleToMapLibreZoom(viewParams.scale, centerWgs84.y),
                bearing: -1 * (viewParams.rotation || 0),
                pitch: 65
            };
        }

        _apply3dViewTo2d(viewState) {
            if (!viewState || !Array.isArray(viewState.center) || viewState.center.length < 2) {
                return;
            }
            var model = this.mbMap && this.mbMap.model;
            if (!model) {
                return;
            }

            var currentView = model.getCurrentViewParams();
            var projectedCenter = Mapbender.mapEngine.transformCoordinate({
                x: viewState.center[0],
                y: viewState.center[1]
            }, 'EPSG:4326', currentView.srsName);

            var options = {
                srsName: currentView.srsName,
                center: [projectedCenter.x, projectedCenter.y]
            };
            if (typeof viewState.zoom === 'number') {
                options.scale = this._mapLibreZoomToScale(
                    viewState.zoom,
                    viewState.center[1]
                );
            }
            if (typeof viewState.bearing === 'number') {
                options.rotation = -1 * viewState.bearing;
            }

            model.applyViewParams(options);
        }

        _postToFrame(type, payload) {
            var frame = this.$frame && this.$frame.get(0);
            if (!frame || !frame.contentWindow) {
                return;
            }
            console.log("POST Message", type, payload);
            frame.contentWindow.postMessage({
                channel: CHANNEL,
                type: type,
                payload: payload ?? {}
            }, window.location.origin);
        }

        _mapLibreZoomToScale(zoom, latitude) {
            var latRad = (latitude || 0) * Math.PI / 180;
            var equatorCircumference = 2 * Math.PI * 6378137;
            var metersPerPixel = Math.cos(latRad) * equatorCircumference / (256 * Math.pow(2, zoom));
            var dpi = parseFloat(this.mbMap.options.dpi) || 72;
            return metersPerPixel * dpi * 39.37;
        }

        _scaleToMapLibreZoom(scale, latitude) {
            if (!scale || scale <= 0) {
                return 16;
            }
            var dpi = parseFloat(this.mbMap.options.dpi) || 72;
            var metersPerPixel = scale / (dpi * 39.37);
            var latRad = (latitude || 0) * Math.PI / 180;
            var equatorCircumference = 2 * Math.PI * 6378137;
            var zoom = Math.log2(Math.cos(latRad) * equatorCircumference / (256 * metersPerPixel));
            return Math.max(0, Math.min(22, zoom));
        }
    }

    window.Mapbender.Element = window.Mapbender.Element || {};
    window.Mapbender.Element.Mb3DView = Mb3DView;
})(jQuery);
