import type React from 'react';
import { ConfigGeneric, type ConfigGenericProps, type ConfigGenericState } from '@iobroker/json-config';
type AdminState = {
    val: unknown;
    ack?: boolean;
} | null;
type CapacityInfo = {
    value: unknown;
    source: unknown;
};
type CapacityProfileCandidate = {
    id: string;
    model: string | null;
    variant: string | null;
    market: string | null;
    modelYear: string | null;
    grossCapacityKwh?: number | null;
    netCapacityKwh?: number | null;
    sourceUrl: string;
};
type Vehicle = {
    id: string;
    vin: string;
    displayName: string;
    gross: CapacityInfo;
    net: CapacityInfo;
    grossOverride: unknown;
    netOverride: unknown;
    commit: AdminState;
    capacityError: boolean;
    profileCandidates: CapacityProfileCandidate[];
    selectedCandidateId: string;
    dirty: boolean;
    stale: boolean;
    grossDraft: string;
    netDraft: string;
    pending: boolean;
};
interface BatteryCapacityState extends ConfigGenericState {
    vehicles: Vehicle[];
    loading: boolean;
    saving: string | null;
    error: string;
    connection: boolean | null;
    adapterAlive: boolean | null;
    noVehicles: boolean;
    validation: Record<string, string>;
}
/** Admin component for reading and updating persisted per-vehicle battery overrides. */
export default class VehicleBatteryCapacity extends ConfigGeneric<ConfigGenericProps, BatteryCapacityState> {
    private pollTimer;
    private disposed;
    private loadSequence;
    private loadInFlight;
    private reloadQueued;
    private readonly submittedCommits;
    /**
     * Initialize UI-only loading and edit state.
     *
     * @param props JSON Config props, including the Admin socket context.
     */
    constructor(props: ConfigGenericProps);
    /** Load persisted states and periodically detect acknowledgements or concurrent updates. */
    componentDidMount(): Promise<void>;
    /** Stop the polling timer when the Admin component closes. */
    componentWillUnmount(): void;
    /** Return the Admin connection and selected instance supplied by JSON Config. */
    private get adminContext();
    /**
     * Translate a component label using the active Admin locale.
     *
     * @param key Message identifier to translate.
     */
    private text;
    /**
     * Read one vehicle's effective capacity, overrides, and persistent commit state.
     *
     * @param id Stable ioBroker vehicle object ID.
     * @param namespace Fully qualified adapter instance namespace.
     */
    private readVehicle;
    private loadVehicles;
    private updateDraft;
    private selectCandidate;
    private reloadVehicle;
    private submit;
    /**
     * Render persisted values, editable overrides, status messages, and commit controls.
     *
     * @param _error JSON Config validation message.
     * @param _disabled Whether the custom field is disabled.
     */
    renderItem(_error: string, _disabled: boolean): React.JSX.Element;
}
export {};
