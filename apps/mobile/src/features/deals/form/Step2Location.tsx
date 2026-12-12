import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { TextField } from "@/components/TextField";
import DealsMap from "@/features/map/DealsMap";
import type { CameraTarget, MapMarker } from "@/features/map/types";
import { useUserLocation } from "@/features/map/useUserLocation";
import { DEFAULT_CENTER, formatDistance, type LatLng } from "@/lib/geo";
import { colors, radius, spacing } from "@/theme";

import {
  getNearbyStores,
  type StoreLocation,
} from "../services/storeLocationsService";
import type {
  DealFormData,
  DealFormErrors,
} from "../validation/dealFormValidation";

type Props = {
  data: DealFormData;
  errors: DealFormErrors;
  onChange: (updates: Partial<DealFormData>) => void;
};

export function Step2Location({ data, errors, onChange }: Props) {
  const {
    location: userLocation,
    status: gpsStatus,
    refresh: refreshGps,
  } = useUserLocation();

  const [stores, setStores] = useState<StoreLocation[]>([]);
  const [isLoadingStores, setIsLoadingStores] = useState(false);
  const [storeFetchError, setStoreFetchError] = useState<string | null>(null);
  const [camera, setCamera] = useState<CameraTarget | null>(null);
  const cameraIdRef = useRef(0);

  const selectedPoint = data.location ?? userLocation ?? DEFAULT_CENTER;
  const isStoreLocked = data.selectedStoreId !== null;

  const moveCameraTo = useCallback((coords: LatLng) => {
    cameraIdRef.current += 1;
    setCamera({
      latitude: coords.latitude,
      longitude: coords.longitude,
      zoom: 16,
      id: cameraIdRef.current,
    });
  }, []);

  const loadStores = useCallback(async (centerPoint: LatLng) => {
    try {
      setIsLoadingStores(true);
      setStoreFetchError(null);
      const list = await getNearbyStores(centerPoint, 5000);
      setStores(list);
    } catch (err) {
      console.error("[Step2Location] Failed to load nearby stores:", err);
      setStoreFetchError(
        "Nie udało się pobrać listy pobliskich sklepów. Możesz wskazać punkt ręcznie.",
      );
    } finally {
      setIsLoadingStores(false);
    }
  }, []);

  useEffect(() => {
    if (!data.location) {
      const initialPoint = userLocation ?? DEFAULT_CENTER;
      onChange({ location: initialPoint });
      void loadStores(initialPoint);
    } else {
      void loadStores(data.location);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Manual map tap or draggable pin move: unlocks inputs and clears any previously selected store
  const handleLocationChange = async (newPoint: LatLng) => {
    const wasStoreSelected = data.selectedStoreId !== null;

    onChange({
      location: newPoint,
      selectedStoreId: null,
      storeName: wasStoreSelected ? "" : data.storeName,
      storeAddress: wasStoreSelected ? "" : data.storeAddress,
      selectedStoreBrandId: null,
      selectedStoreBrandName: null,
      applyToAllChainStores: false,
    });
    moveCameraTo(newPoint);
    void loadStores(newPoint);
  };

  // Selecting an existing store from a map pin or the nearby list locks the store fields
  const handleSelectStore = async (storeId: string) => {
    const store = stores.find((s) => s.id === storeId);
    if (!store) return;

    const coords = { latitude: store.latitude, longitude: store.longitude };
    onChange({
      location: coords,
      selectedStoreId: store.id,
      storeName: store.name,
      storeAddress: store.address ?? "",
      selectedStoreBrandId: store.brandId ?? null,
      selectedStoreBrandName: store.brandName ?? null,
      applyToAllChainStores: false,
    });
    moveCameraTo(coords);
  };

  const handleUseMyLocation = async () => {
    const pos = (await refreshGps()) ?? userLocation;
    if (!pos) return;

    const wasStoreSelected = data.selectedStoreId !== null;
    onChange({
      location: pos,
      selectedStoreId: null,
      storeName: wasStoreSelected ? "" : data.storeName,
      storeAddress: wasStoreSelected ? "" : data.storeAddress,
      selectedStoreBrandId: null,
      selectedStoreBrandName: null,
      applyToAllChainStores: false,
    });
    moveCameraTo(pos);
    void loadStores(pos);
  };

  const storeMarkers = useMemo<MapMarker[]>(
    () =>
      stores.map((store) => ({
        id: store.id,
        latitude: store.latitude,
        longitude: store.longitude,
        emoji: "🏪",
        color:
          store.id === data.selectedStoreId
            ? colors.primary
            : colors.neutralDark,
        label: store.name,
      })),
    [stores, data.selectedStoreId],
  );

  return (
    <View style={styles.container}>
      {/* 1. GPS status & recenter */}
      <View style={styles.gpsRow}>
        <View style={styles.gpsStatus}>
          <Text style={styles.gpsStatusLabel}>Status lokalizacji:</Text>
          {gpsStatus === "granted" ? (
            <Badge tone="accent" label="GPS aktywny" />
          ) : gpsStatus === "loading" ? (
            <Badge tone="muted" label="Ustalanie pozycji..." />
          ) : (
            <Badge tone="highlight" label="Brak dostępu do GPS" />
          )}
        </View>

        <Button
          variant="tonal"
          size="sm"
          icon="location-outline"
          label="Moja lokalizacja"
          onPress={handleUseMyLocation}
        />
      </View>

      {gpsStatus === "denied" ? (
        <View style={styles.warningNotice}>
          <Text style={styles.warningText}>
            Dostęp do GPS jest wyłączony. Użyto domyślnego punktu w Krakowie.
            Możesz przesunąć pinezkę lub wybrać sklep z listy poniżej.
          </Text>
        </View>
      ) : null}

      {/* 2. Interactive map with draggable pin */}
      <View style={styles.mapCard}>
        <Text style={styles.mapHint}>
          Dotknij mapy, przeciągnij pinezkę lub kliknij wybrany sklep:
        </Text>
        <View style={styles.mapContainer}>
          <DealsMap
            initialCenter={selectedPoint}
            initialZoom={16}
            markers={storeMarkers}
            userLocation={userLocation}
            selectedMarkerId={data.selectedStoreId}
            camera={camera}
            pickedLocation={selectedPoint}
            onPickedLocationChange={handleLocationChange}
            onMarkerPress={handleSelectStore}
            onMapPress={async (coords) => {
              if (coords) {
                await handleLocationChange(coords);
              }
            }}
            onOpenUrl={async (url) => {
              await Linking.openURL(url);
            }}
            dom={{ style: styles.mapElement, scrollEnabled: false }}
          />
        </View>
      </View>

      {errors.location ? (
        <Text style={styles.errorText}>{errors.location}</Text>
      ) : null}

      {/* 3. Selected location details */}
      <Card elevation="sm" bordered style={styles.selectedLocationCard}>
        <View style={styles.selectedHeaderRow}>
          <Text style={styles.selectedLabel}>Szczegóły miejsca:</Text>
          {isStoreLocked ? (
            <Badge tone="primary" label="Wybrany sklep" />
          ) : (
            <Badge tone="muted" label="Własny punkt" />
          )}
        </View>

        <Text style={styles.selectedCoords}>
          Współrzędne: {selectedPoint.latitude.toFixed(5)},{" "}
          {selectedPoint.longitude.toFixed(5)}
        </Text>

        <View style={isStoreLocked ? styles.lockedInputs : undefined}>
          <TextField
            label="Nazwa sklepu / lokalu *"
            hint={isStoreLocked ? "zablokowane (sklep z mapy)" : "wymagane"}
            placeholder="np. Biedronka, Żabka, Pizzeria..."
            value={data.storeName}
            editable={!isStoreLocked}
            clearable={!isStoreLocked}
            maxLength={120}
            onChangeText={(storeName) => onChange({ storeName })}
            error={errors.storeName}
            containerStyle={styles.fieldSpacing}
          />

          <TextField
            label="Adres"
            hint={isStoreLocked ? "zablokowane" : "opcjonalnie"}
            placeholder="np. ul. Floriańska 12"
            value={data.storeAddress}
            editable={!isStoreLocked}
            clearable={!isStoreLocked}
            maxLength={200}
            onChangeText={(storeAddress) => onChange({ storeAddress })}
            error={errors.storeAddress}
            containerStyle={styles.fieldSpacing}
          />
        </View>

        {isStoreLocked ? (
          <Text style={styles.lockedHint}>
            Kliknij w inne miejsce na mapie lub przesuń pinezkę, aby odblokować
            i wpisać własną nazwę lokalu.
          </Text>
        ) : null}
      </Card>

      {/* 4. Nearby stores list */}
      <View style={styles.storesSection}>
        <Text style={styles.sectionTitle}>Pobliskie sklepy i punkty:</Text>
        <Text style={styles.sectionSubtitle}>
          Wybierz sklep z listy, aby automatycznie uzupełnić nazwę i adres:
        </Text>

        {isLoadingStores ? (
          <View style={styles.loaderContainer}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={styles.loaderText}>
              Wyszukiwanie sklepów w okolicy...
            </Text>
          </View>
        ) : storeFetchError ? (
          <EmptyState
            card
            tone="danger"
            title="Błąd pobierania"
            message={storeFetchError}
            action={{
              label: "Spróbuj ponownie",
              onPress: () => void loadStores(selectedPoint),
            }}
          />
        ) : stores.length === 0 ? (
          <EmptyState
            card
            title="Brak zapisanych sklepów"
            message="W promieniu 5 km nie ma zarejestrowanych sklepów. Wpisz nazwę sklepu lub lokalu powyżej."
          />
        ) : (
          <View style={styles.storesList}>
            {stores.map((item, index) => {
              const isSelected = data.selectedStoreId === item.id;
              return (
                <View key={item.id}>
                  {index > 0 ? <View style={styles.separator} /> : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => void handleSelectStore(item.id)}
                    style={[
                      styles.storeItem,
                      isSelected && styles.storeItemSelected,
                    ]}
                  >
                    <View style={styles.storeIconWrap}>
                      <Text style={styles.storeIcon}>🏪</Text>
                    </View>

                    <View style={styles.storeInfo}>
                      <Text
                        style={[
                          styles.storeItemName,
                          isSelected && styles.storeItemNameSelected,
                        ]}
                      >
                        {item.name}
                      </Text>
                      {item.address ? (
                        <Text style={styles.storeItemAddress}>
                          {item.address}
                        </Text>
                      ) : null}
                    </View>

                    {item.distanceMeters !== undefined ? (
                      <Text style={styles.distanceBadge}>
                        {formatDistance(item.distanceMeters)}
                      </Text>
                    ) : null}
                  </Pressable>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.lg,
  },
  gpsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  gpsStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    flexShrink: 1,
  },
  gpsStatusLabel: {
    fontSize: 12,
    color: colors.textMuted,
  },
  warningNotice: {
    backgroundColor: colors.surfaceContainerLow,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderLeftWidth: 3,
    borderLeftColor: colors.accent,
  },
  warningText: {
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 16,
  },
  mapCard: {
    gap: spacing.xs,
  },
  mapHint: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.textMuted,
  },
  mapContainer: {
    height: 220,
    borderRadius: radius.lg,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },
  mapElement: {
    width: "100%",
    height: "100%",
  },
  selectedLocationCard: {
    padding: spacing.md,
    gap: spacing.xs,
  },
  selectedHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  selectedLabel: {
    fontSize: 13,
    color: colors.text,
    fontWeight: "700",
  },
  selectedCoords: {
    fontSize: 11,
    color: colors.textMuted,
    fontFamily: "monospace",
  },
  fieldSpacing: {
    marginTop: spacing.xs,
  },
  lockedInputs: {
    opacity: 0.65,
  },
  lockedHint: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: spacing.xs,
    lineHeight: 16,
  },
  storesSection: {
    gap: spacing.xs,
  },
  storesList: {
    marginTop: spacing.xs,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.text,
  },
  sectionSubtitle: {
    fontSize: 13,
    color: colors.textMuted,
    marginBottom: spacing.xs,
  },
  loaderContainer: {
    padding: spacing.lg,
    alignItems: "center",
    gap: spacing.xs,
  },
  loaderText: {
    fontSize: 13,
    color: colors.textMuted,
  },
  separator: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 4,
  },
  storeItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    gap: spacing.sm,
    minHeight: 48,
  },
  storeItemSelected: {
    backgroundColor: colors.primarySoft,
  },
  storeIconWrap: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceContainerLow,
    alignItems: "center",
    justifyContent: "center",
  },
  storeIcon: {
    fontSize: 16,
  },
  storeInfo: {
    flex: 1,
    gap: 2,
  },
  storeItemName: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.text,
  },
  storeItemNameSelected: {
    color: colors.primaryDark,
    fontWeight: "700",
  },
  storeItemAddress: {
    fontSize: 12,
    color: colors.textMuted,
  },
  distanceBadge: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.textMuted,
  },
  errorText: {
    fontSize: 12,
    color: colors.danger,
    marginTop: spacing.xs,
  },
});
