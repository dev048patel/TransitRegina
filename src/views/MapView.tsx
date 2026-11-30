/**
 Only responsible for UX/UI rendering. 
 It receives all data as props and determines how the map looks on screen. It contains NO business logic.
 */
import React, { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import { GoogleMap, Marker, Polyline } from '@react-google-maps/api';
import { Coordinates, isTouchDevice, MapModel } from '../models/MapModel';
import { viewForPoints } from '../models/MapFit';
import { TripOption } from '../models/transit/RoutePlanning';
import { BusPosition } from '../models/transit/BusPosition';
import { Stop } from '../models/transit/Stop';
import { StopDirection, STOP_DIRECTION_ARROW, STOP_DIRECTION_HEADING, STOP_DIRECTION_LABEL, directionOfStop } from '../models/transit/StopDirection';
import { MapViewProps } from '../models/views/MapViewProps';
import transitColors from '../models/data/transitColors';
import StopDetailPanel from './components/transit/StopDetailPanel';
import Navbar from './Navbar';
import TripPlannerModal from './components/transit/TripPlannerModal';
import BusSuggestionPanel from './components/transit/BusSuggestionPanel';
import RouteTrackingOverlay from './components/transit/RouteTrackingOverlay';
import TrackingPanel from './components/transit/TrackingPanel';
import UserLocationMarker from './components/transit/UserLocationMarker';
import LiveBusMarker, { ABOVE_BUSES_Z } from './components/transit/LiveBusMarker';
import { useMarkerCharacter } from '../controllers/useMarkerCharacter';
import { useUsageTracking } from '../controllers/hooks/useUsageTracking';
import { useTripWalksController } from '../controllers/useWalkPathsController';
import { stopIconFor } from '../models/data/stopIcons';
import { applyCharacterTheme } from '../models/data/characterThemes';
import PlaceBubble, { destinationPinFor } from './components/transit/PlaceBubble';

/** On phones the suggestions card (or Trip Planner panel) covers this share of the screen height while a trip is previewed (App.css) */
const PREVIEW_CARD_PHONE = 0.3;

/*
 -> <MapView isLoaded={...} center={...} />
 */
export const MapView: React.FC<MapViewProps> = ({
  isLoaded,
  loadError,
  center,
  setCenter,
  options,
  containerStyle,
  zoom,
  setZoom,
  stops,
  routes,
  selectedRoute,
  setSelectedRoute,
  routePaths,
  liveBuses,
  handlePlaceSelect,
  handleMapPlacePick,
  selectedPlaceMarker,
  setSelectedPlaceMarker,
  currentZoom,
  onZoomChanged,
  activeDetours,
  weather,
  linkedStop,
}) => {
  const [showTripPlanner, setShowTripPlanner] = useState(false);
  const [showInfoWindow, setShowInfoWindow] = useState(false);
  const [showBusSuggestions, setShowBusSuggestions] = useState(false);
  const [activeTracking, setActiveTracking] = useState<TripOption | null>(null);
  // The tracked trip's walks along sidewalks and paths, for the map and the panel's walk times
  const trackingWalks = useTripWalksController(activeTracking);
  // A trip planned for later, previewed on the map from the suggestions panel ("Preview on map")
  const [previewTrip, setPreviewTrip] = useState<TripOption | null>(null);
  // A Trip Planner option previewed on the map (between two saved locations); it takes the map over from the rest
  const [plannerPreview, setPlannerPreview] = useState<TripOption | null>(null);
  const handlePlannerPreview = useCallback((trip: TripOption | null) => {
    setPlannerPreview(trip);
    if (!trip) return;
    setShowBusSuggestions(false);
    setShowStopDetail(false);
    setShowInfoWindow(false);
  }, []);
  const [selectedBus, setSelectedBus] = useState<BusPosition | null>(null);
  const [selectedStop, setSelectedStop] = useState<Stop | null>(null);
  const [showStopDetail, setShowStopDetail] = useState(false);

  // Bus stops are drawn to match the user's chosen map character
  const { character } = useMarkerCharacter();
  // What riders do, for the admin Usage page
  const { track } = useUsageTracking();
  const stopIcon = stopIconFor(character);
  const placePin = destinationPinFor(character);

  // Phones and tablets: a tap on the map doesn't pick a destination
  const isTouch = useMemo(isTouchDevice, []);

  // Whether the map has already been brought to the rider's first GPS fix. Kept here, not in UserLocationMarker:
  // the GoogleMap below is rebuilt (its key) when a search or a trip moves the map, which also rebuilt the marker
  // and pulled the map back to the rider at stop zoom. Anything that moves the map on purpose sets it too.
  const riderCentered = useRef(false);

  // Theme the map screens to the chosen character; other pages keep the original colours
  useEffect(() => {
    applyCharacterTheme(character);
    return () => applyCharacterTheme('default');
  }, [character]);

  // Handle stop marker click — open the departure board panel
  const handleStopClick = (stop: Stop) => {
    track('stop_opened', { stop: stop.STOP_ID, name: stop.STOP_NAME });
    setSelectedStop(stop);
    setShowStopDetail(true);
    setShowBusSuggestions(false);
    setShowInfoWindow(false);
  };
  // Arriving from a stop page (/map?stop=0742): open that stop's departure board
  useEffect(() => {
    if (linkedStop && isLoaded) { riderCentered.current = true; handleStopClick(linkedStop); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedStop, isLoaded]);

  // Get route color from transitColors data
  const getRouteColor = (routeNum: string): string => {
    const match = transitColors.find(c => c.route_id === parseInt(routeNum));
    return match ? match.colour : '#1a73e8';
  };

  // When a place is selected, also show the place bubble
  const handlePlaceSelectWithPopup = (place: any) => {
    riderCentered.current = true;
    handlePlaceSelect(place);
    setShowInfoWindow(true);
    setShowBusSuggestions(false);
    setShowStopDetail(false);
  };

  // Tapping the map: a named place (shop, park, school…) or any bare spot becomes the destination,
  // with the same character bubble a search result gets
  const handleMapClick = async (e: google.maps.MapMouseEvent) => {
    if (activeTracking || plannerPreview || !e.latLng) return;
    const placeId = (e as google.maps.IconMouseEvent).placeId;
    // Swap Google's own place popup for the character bubble
    if (placeId) e.stop();
    // On a small screen taps are mostly panning: never open a popup, destinations come from the search box
    if (isTouch) return;
    // A tap on empty map while the bubble is open just dismisses it
    if (!placeId && showInfoWindow) { setShowInfoWindow(false); return; }

    const picked = await handleMapPlacePick({ lat: e.latLng.lat(), lng: e.latLng.lng() }, placeId || undefined);
    if (!picked) return;
    riderCentered.current = true;
    setShowInfoWindow(true);
    setShowBusSuggestions(false);
    setShowStopDetail(false);
  };

  // Search box cleared: drop the flag, bubble and suggestions for that place
  const handleClearPlace = useCallback(() => {
    setSelectedPlaceMarker(null);
    setShowInfoWindow(false);
    setShowBusSuggestions(false);
  }, [setSelectedPlaceMarker]);

  // The previewed trip, while the panel that chose it (Trip Planner or suggestions) is open and nothing is tracked
  const shownPreview = activeTracking ? null : plannerPreview ?? (showBusSuggestions ? previewTrip : null);
  const previewWalks = useTripWalksController(shownPreview);
  // Whole trip in view: start, every stop, destination, clear of the panel (top right; on phones the top of the screen)
  useEffect(() => {
    const map = mapRef.current;
    if (!shownPreview || !map) return;
    riderCentered.current = true;
    const points = [
      { lat: shownPreview.originLat, lng: shownPreview.originLng },
      { lat: shownPreview.destLat, lng: shownPreview.destLng },
      ...shownPreview.segments.flatMap(s => [{ lat: s.fromStopLat, lng: s.fromStopLng }, { lat: s.toStopLat, lng: s.toStopLng }]),
    ];
    const phone = window.matchMedia('(max-width: 640px)').matches;
    const { clientWidth: width, clientHeight: height } = map.getDiv();
    // Not map.fitBounds: held inside Regina, it can land the trip under the card on a phone (see MapFit)
    const view = viewForPoints(points, width, height, phone
      ? { top: Math.round(54 + height * PREVIEW_CARD_PHONE + 16), bottom: 30, left: 30, right: 30 }
      : { top: 70, bottom: 40, left: 40, right: 390 },
      { maxZoom: 16, restriction: MapModel.options.restriction?.latLngBounds });
    if (!view) return;
    map.setZoom(view.zoom);
    map.setCenter(view.center);
  }, [shownPreview]);

  // When a route card is clicked, start tracking and recenter to user GPS
  const tripStartedAt = useRef(0);
  const handleSelectRoute = (option: TripOption, rank?: number) => {
    tripStartedAt.current = Date.now();
    track('trip_started', { routes: option.segments.map(s => s.routeNum).join('>'), minutes: Math.round(option.totalTimeWithWait ?? option.totalTime), place: selectedPlaceMarker?.name?.split(',')[0], rank });
    riderCentered.current = true;
    setActiveTracking(option);
    setShowBusSuggestions(false);
    setShowTripPlanner(false);
    setSelectedRoute(null);
    // Recenter map to user's origin location
    setCenter({ lat: option.originLat, lng: option.originLng });
    setZoom(14);
  };

  const handleStopTracking = () => {
    track('trip_stopped', { how: 'stopped', after_min: Math.round((Date.now() - tripStartedAt.current) / 60_000) });
    setActiveTracking(null);
    setSelectedRoute(null);
    setSelectedPlaceMarker(null); // Remove the destination marker from map
  };

  // Go back to suggestions without clearing the destination
  const handleBackToSuggestions = () => {
    track('trip_stopped', { how: 'back', after_min: Math.round((Date.now() - tripStartedAt.current) / 60_000) });
    setActiveTracking(null);
    setShowBusSuggestions(true);
  };

  // Use a ref to track the map instance for zoom change events
  const mapRef = useRef<google.maps.Map | null>(null);

  // Track visible map bounds for viewport culling (only render on-screen stops)
  const [mapBounds, setMapBounds] = useState<{ n: number; s: number; e: number; w: number } | null>(null);

  const updateBounds = useCallback(() => {
    if (mapRef.current) {
      const b = mapRef.current.getBounds();
      if (b) {
        const ne = b.getNorthEast();
        const sw = b.getSouthWest();
        setMapBounds({ n: ne.lat(), s: sw.lat(), e: ne.lng(), w: sw.lng() });
      }
    }
  }, []);

  const onMapLoad = useCallback((map: google.maps.Map) => {
    mapRef.current = map;
    // A rebuilt map (new key after a search or a trip) starts at its own zoom without a zoom_changed event, so
    // report it: otherwise the stop rule and bus size kept the old map's zoom (all stops drawn at zoom 15 on desktop)
    const startZoom = map.getZoom();
    if (startZoom != null) onZoomChanged(startZoom);
  }, [onZoomChanged]);

  const handleZoomChanged = useCallback(() => {
    if (mapRef.current) {
      onZoomChanged(mapRef.current.getZoom() || 11);
    }
  }, [onZoomChanged]);

  // Filter stops to only those within the visible viewport
  const viewportStops = useMemo(() => {
    if (!mapBounds || stops.length === 0) return stops;
    return stops.filter(stop => {
      const lat = parseFloat(stop.LAT);
      const lng = parseFloat(stop.LON);
      return lat >= mapBounds.s && lat <= mapBounds.n && lng >= mapBounds.w && lng <= mapBounds.e;
    });
  }, [stops, mapBounds]);
  if (loadError) return <div>Error Loading maps</div>;
  if (!isLoaded) return <div>Loading Maps...</div>;

  const currentRoute = routes.find(r => r.ROUTE_NUM === selectedRoute);
  const routeColor = currentRoute?.ROUTE_COLO ? `#${currentRoute.ROUTE_COLO}` : '#FF0000';

  return (
    <div className="relative h-[100dvh] w-full">
      {/* Hide Navbar when tracking is active for clean view */}
      {!activeTracking && (
        <Navbar
          onPlaceSelect={handlePlaceSelectWithPopup}
          onClearPlace={handleClearPlace}
          routes={routes}
          selectedRoute={selectedRoute}
          onRouteSelect={(routeNum) => {
            if (routeNum) track('route_selected', { route: routeNum });
            setSelectedRoute(routeNum);
            // Clearing the route also lets go of the bus that picked it
            if (!routeNum) setSelectedBus(null);
          }}
          onPreviewTrip={handlePlannerPreview}
        />
      )}

      <TripPlannerModal
        isOpen={showTripPlanner}
        onClose={() => setShowTripPlanner(false)}
        onSelectRoute={handleSelectRoute}
        liveBuses={liveBuses}
        weather={weather}
      />

      {/* Bus Suggestion Panel (shown after the user confirms in the place bubble) */}
      {showBusSuggestions && selectedPlaceMarker && !activeTracking && (
        <BusSuggestionPanel
          destination={{
            lat: selectedPlaceMarker.location.lat,
            lng: selectedPlaceMarker.location.lng,
            name: selectedPlaceMarker.name
          }}
          onClose={() => setShowBusSuggestions(false)}
          onSelectRoute={handleSelectRoute}
          onPreviewTrip={setPreviewTrip}
          liveBuses={liveBuses}
          weather={weather}
          character={character}
        />
      )}

      {/* Stop Detail Panel (departure board for a selected stop) */}
      {showStopDetail && selectedStop && !activeTracking && (
        <StopDetailPanel
          stop={selectedStop}
          onClose={() => {
            setShowStopDetail(false);
            setSelectedStop(null);
          }}
        />
      )}

      {/* Tracking Panel (bottom sheet) */}
      {activeTracking && (
        <TrackingPanel tripOption={activeTracking} walks={trackingWalks} onStopTracking={handleStopTracking} onBack={handleBackToSuggestions} destinationName={selectedPlaceMarker?.name} />
      )}


      {/* GoogleMap Component */}
      <GoogleMap
        key={`map-${center.lat}-${center.lng}-${activeTracking ? 'tracking' : 'idle'}`}
        mapContainerStyle={containerStyle}
        zoom={zoom}
        center={center}
        options={options}
        onLoad={onMapLoad}
        onZoomChanged={handleZoomChanged}
        onIdle={updateBounds}
        onClick={handleMapClick}
      >
        {/* Route Tracking Overlay (when tracking is active) */}
        {activeTracking && (
          <RouteTrackingOverlay tripOption={activeTracking} walks={trackingWalks} />
        )}

        {/* A trip planned for later, previewed: the walks, the buses and their stops */}
        {shownPreview && (
          <RouteTrackingOverlay tripOption={shownPreview} walks={previewWalks} preview />
        )}

        {/* Render Stops — viewport-culled, hidden during tracking */}
        {!activeTracking && !shownPreview && viewportStops.map((stop) => (
          <Marker
            key={stop.STOP_ID}
            position={{
              lat: parseFloat(stop.LAT),
              lng: parseFloat(stop.LON),
            }}
            title={`${stop.STOP_NAME} (#${stop.STOP_ID})`}
            icon={{
              url: stopIcon.url,
              scaledSize: isLoaded ? new google.maps.Size(stopIcon.width, stopIcon.height) : undefined,
              anchor: isLoaded ? new google.maps.Point(stopIcon.anchorX, stopIcon.anchorY) : undefined,
            }}
            // In front of the buses, so a bus waiting at a stop doesn't cover it
            zIndex={ABOVE_BUSES_Z}
            onClick={() => handleStopClick(stop)}
          />
        ))}

        {/* Render Route Polylines (hide during tracking) */}
        {!activeTracking && !shownPreview && routePaths.map((path, index) => (
          <Polyline
            key={index}
            path={path}
            options={{
              strokeColor: routeColor,
              strokeOpacity: 0.8,
              strokeWeight: 5,
            }}
          />
        ))}

        {/* Render Active Detour Polylines (red, drawn on top of regular route) */}
        {!activeTracking && activeDetours.map((detour) => (
          <Polyline
            key={`detour-${detour.detourId}`}
            path={detour.path}
            options={{
              strokeColor: detour.color,
              strokeOpacity: detour.opacity,
              strokeWeight: 5,
              zIndex: 100,
            }}
          />
        ))}

        {/* Selected place: themed flag pin + the character's speech bubble */}
        {selectedPlaceMarker && !activeTracking && !shownPreview && (
          <Marker
            position={selectedPlaceMarker.location}
            title={selectedPlaceMarker.name}
            zIndex={ABOVE_BUSES_Z + 1}
            icon={{
              url: placePin.url,
              scaledSize: isLoaded ? new google.maps.Size(placePin.width, placePin.height) : undefined,
              anchor: isLoaded ? new google.maps.Point(placePin.anchorX, placePin.anchorY) : undefined,
            }}
            onClick={() => setShowInfoWindow(true)}
          />
        )}
        {selectedPlaceMarker && !activeTracking && !shownPreview && showInfoWindow && (
          <PlaceBubble
            character={character}
            position={selectedPlaceMarker.location}
            name={selectedPlaceMarker.name}
            onConfirm={() => { setShowInfoWindow(false); setShowBusSuggestions(true); }}
            onClose={() => { setShowInfoWindow(false); setSelectedPlaceMarker(null); }}
          />
        )}

        {/* User's live GPS location — chosen character marker */}
        <UserLocationMarker centeredRef={riderCentered} />

        {/* Live buses in their route colours, gliding between position reports */}
        {(activeTracking || shownPreview
          ? liveBuses.filter(bus => {
            const trackingRoutes = new Set((activeTracking ?? shownPreview)!.segments.map(s => s.routeNum));
            return trackingRoutes.has(String(bus.route_num));
          })
          : liveBuses
        ).map((bus) => {
          const matchedRoute = routes.find(r => r.ROUTE_NUM === String(bus.route_num));
          return (
            <LiveBusMarker
              key={bus.bus_id}
              bus={bus}
              color={matchedRoute?.ROUTE_COLO ? `#${matchedRoute.ROUTE_COLO}` : '#1a73e8'}
              selected={selectedBus?.bus_id === bus.bus_id}
              zoom={currentZoom}
              onSelect={() => {
                track('bus_opened', { bus: String(bus.bus_id), route: String(bus.route_num) });
                setSelectedBus(bus);
                setSelectedRoute(String(bus.route_num));
              }}
              onClose={() => setSelectedBus(null)}
            />
          );
        })}
      </GoogleMap>
    </div>
  );
};
