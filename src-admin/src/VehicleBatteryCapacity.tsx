import type React from 'react';
import {
	Alert,
	Box,
	Button,
	Card,
	CardContent,
	CircularProgress,
	Divider,
	Link,
	MenuItem,
	Stack,
	TextField,
	Typography,
} from '@mui/material';
import { ConfigGeneric, type ConfigGenericProps, type ConfigGenericState } from '@iobroker/json-config';
import { I18n } from '@iobroker/gui-components';

type AdminState = { val: unknown; ack?: boolean } | null;
type CapacityInfo = { value: unknown; source: unknown };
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

type MessageKey =
	| 'title'
	| 'intro'
	| 'refresh'
	| 'reload'
	| 'save'
	| 'vehicle'
	| 'vin'
	| 'gross'
	| 'net'
	| 'automatic'
	| 'source'
	| 'notAvailable'
	| 'connectionMissing'
	| 'stopped'
	| 'pending'
	| 'noVehicles'
	| 'loadError'
	| 'stale'
	| 'invalidPair'
	| 'invalidValue'
	| 'help'
	| 'evdb'
	| 'adac'
	| 'saved'
	| 'effective'
	| 'sourceManual'
	| 'sourceProfile'
	| 'sourceUnresolved'
	| 'sourceUnknown'
	| 'sourceConflict'
	| 'sourceApi'
	| 'profileMatches'
	| 'selectProfile'
	| 'profileHelp'
	| 'rejected';
type CapacitySourceKey =
	| 'sourceManual'
	| 'sourceProfile'
	| 'sourceUnresolved'
	| 'sourceUnknown'
	| 'sourceConflict'
	| 'sourceApi';
interface CapacitySourcePresentation {
	key: CapacitySourceKey;
	url?: string;
}
const getCapacitySourcePresentation = (value: unknown): CapacitySourcePresentation => {
	const source = typeof value === 'string' ? value : 'unknown';
	const url = source.match(/https?:\/\/[^\s]+/)?.[0];
	if (source.startsWith('unresolved profile candidate (not effective): ')) {
		return { key: 'sourceUnresolved', ...(url ? { url } : {}) };
	}
	if (source.startsWith('profile: ')) {
		return { key: 'sourceProfile', ...(url ? { url } : {}) };
	}
	if (source === 'manual') {
		return { key: 'sourceManual' };
	}
	if (source === 'conflict') {
		return { key: 'sourceConflict' };
	}
	if (source === 'api') {
		return { key: 'sourceApi' };
	}
	return { key: 'sourceUnknown' };
};
const messages: Record<string, Record<MessageKey, string>> = {
	en: {
		title: 'Per-vehicle battery capacity',
		intro: 'Capacity overrides are stored with each vehicle and remain available while the adapter is stopped. Enter 0 for automatic detection.',
		profileMatches: 'Possible vehicle matches',
		selectProfile: 'Select a possible match',
		profileHelp:
			'Selecting a match fills the editable gross/net fields; missing values are set to 0 (automatic). Review them and use “Save both values” to save. Only profiles bundled with the adapter are offered.',
		refresh: 'Refresh',
		reload: 'Discard edits and reload',
		save: 'Save both values',
		vehicle: 'Vehicle',
		vin: 'VIN',
		gross: 'Gross capacity (kWh)',
		net: 'Usable / net capacity (kWh)',
		automatic: '0 = automatic',
		source: 'Source',
		notAvailable: 'Not available',
		connectionMissing:
			'The adapter is not connected to the SAIC cloud. Existing vehicle data can still be viewed; new commits will wait for the next adapter start.',
		stopped:
			'The adapter is stopped. Saved values remain available; a submitted commit will be processed when the adapter starts again.',
		pending:
			'A capacity change has been submitted and is waiting for adapter confirmation. You can save another change after it is processed.',
		noVehicles:
			'No persisted vehicle capacity data was found. Start the adapter and refresh after it has created the vehicle objects.',
		loadError: 'Could not read vehicle data through the Admin connection.',
		stale: 'Saved overrides or their pending commit changed while you were editing. Reload before saving to use the latest values.',
		invalidPair: 'Enter finite values greater than or equal to 0; net capacity must not exceed gross capacity.',
		invalidValue: 'Enter a finite number greater than or equal to 0.',
		help: 'Gross is the full pack capacity; net is the factory-usable capacity used for energy estimates. Advertised sizes are often gross. Match model, model year, market, and battery variant; prefer manufacturer specifications that name the capacity type. Sources:',
		evdb: 'EV Database',
		adac: 'ADAC',
		saved: 'The adapter confirmed that the capacity values were saved.',
		effective: 'Resolved capacities',
		sourceManual: 'Manual setting',
		sourceProfile: 'Automatically matched profile',
		sourceUnresolved: 'Possible vehicle match, but not verified; no capacity was applied automatically.',
		sourceUnknown: 'No reliable automatic match',
		sourceConflict: 'Capacity values conflict; no effective values are shown.',
		sourceApi: 'SAIC value; meaning unverified',
		rejected:
			'The adapter rejected the change or detected a capacity conflict. The previously saved overrides were kept.',
	},
	de: {
		title: 'Batteriekapazität je Fahrzeug',
		intro: 'Überschreibungen werden beim jeweiligen Fahrzeug gespeichert und bleiben auch bei gestopptem Adapter erhalten. 0 aktiviert die automatische Erkennung.',
		profileMatches: 'Mögliche Fahrzeugtreffer',
		selectProfile: 'Möglichen Treffer auswählen',
		profileHelp:
			'Wenn Sie einen Treffer auswählen, werden die editierbaren Brutto-/Nettowerte ausgefüllt; fehlende Werte werden auf 0 (automatisch) gesetzt. Prüfen Sie die Werte und speichern Sie sie mit „Beide Werte speichern“. Angeboten werden nur lokal hinterlegte Profile.',
		refresh: 'Aktualisieren',
		reload: 'Änderungen verwerfen und neu laden',
		save: 'Beide Werte speichern',
		vehicle: 'Fahrzeug',
		vin: 'FIN',
		gross: 'Bruttokapazität (kWh)',
		net: 'Nutzbare / Nettokapazität (kWh)',
		automatic: '0 = automatisch',
		source: 'Quelle',
		notAvailable: 'Nicht verfügbar',
		connectionMissing:
			'Der Adapter ist nicht mit der SAIC-Cloud verbunden. Vorhandene Fahrzeugdaten können weiterhin angezeigt werden; neue Aufträge warten auf den nächsten Adapterstart.',
		stopped:
			'Der Adapter ist gestoppt. Gespeicherte Werte bleiben verfügbar; ein übermittelter Auftrag wird beim nächsten Start verarbeitet.',
		pending:
			'Eine Kapazitätsänderung wurde gesendet und wartet auf die Bestätigung des Adapters. Weitere Änderungen können erst danach gespeichert werden.',
		noVehicles:
			'Keine gespeicherten Fahrzeug-Kapazitätsdaten gefunden. Starten Sie den Adapter und aktualisieren Sie, sobald die Fahrzeugobjekte erstellt wurden.',
		loadError: 'Fahrzeugdaten konnten nicht über die Admin-Verbindung gelesen werden.',
		stale: 'Die gespeicherten Werte oder der Status des Speicherauftrags haben sich während der Bearbeitung geändert. Laden Sie neu, bevor Sie speichern.',
		invalidPair:
			'Geben Sie endliche Werte größer oder gleich 0 ein; die Nettokapazität darf die Bruttokapazität nicht überschreiten.',
		invalidValue: 'Geben Sie eine endliche Zahl größer oder gleich 0 ein.',
		help: 'Brutto ist die gesamte Akkukapazität; netto ist die ab Werk nutzbare Kapazität für die Energieberechnung. Beworbene Größen sind oft brutto. Gleichen Sie Modell, Modelljahr, Markt und Batterievariante ab; bevorzugen Sie Herstellerdaten, die die Kapazitätsart eindeutig benennen. Quellen:',
		evdb: 'EV Database',
		adac: 'ADAC',
		saved: 'Der Adapter hat bestätigt, dass die Kapazitätswerte gespeichert wurden.',
		effective: 'Ermittelte Kapazitäten',
		sourceManual: 'Manuelle Einstellung',
		sourceProfile: 'Automatisch zugeordnetes Fahrzeugprofil',
		sourceUnresolved:
			'Möglicher Fahrzeugtreffer, aber nicht verlässlich bestätigt; es wurden keine Kapazitätswerte automatisch übernommen.',
		sourceUnknown: 'Keine sichere automatische Zuordnung',
		sourceConflict: 'Widersprüchliche Kapazitätswerte; es werden keine wirksamen Werte angezeigt.',
		sourceApi: 'SAIC-Angabe; Bedeutung nicht verifiziert',
		rejected:
			'Der Adapter hat die Änderung abgelehnt oder einen Kapazitätskonflikt erkannt. Die zuvor gespeicherten Werte blieben erhalten.',
	},
	ru: {
		title: 'Емкость аккумулятора для каждого автомобиля',
		intro: 'Переопределения сохраняются для каждого автомобиля и доступны, даже если адаптер остановлен. Значение 0 включает автоматическое определение.',
		profileMatches: 'Возможные варианты автомобиля',
		selectProfile: 'Выберите возможный вариант',
		profileHelp:
			'При выборе варианта заполняются редактируемые поля полной и полезной емкости; отсутствующие значения устанавливаются в 0 (автоматически). Проверьте значения и сохраните их кнопкой «Сохранить оба значения». Предлагаются только профили, встроенные в адаптер.',
		refresh: 'Обновить',
		reload: 'Отменить изменения и загрузить заново',
		save: 'Сохранить оба значения',
		vehicle: 'Автомобиль',
		vin: 'VIN',
		gross: 'Полная емкость (кВт·ч)',
		net: 'Полезная / чистая емкость (кВт·ч)',
		automatic: '0 = автоматически',
		source: 'Источник',
		notAvailable: 'Недоступно',
		connectionMissing:
			'Адаптер не подключен к облаку SAIC. Существующие данные можно просматривать; новые запросы будут обработаны после следующего запуска адаптера.',
		stopped:
			'Адаптер остановлен. Сохраненные значения доступны; отправленный запрос будет обработан при запуске адаптера.',
		pending:
			'Изменение емкости отправлено и ожидает подтверждения адаптера. Сохранить следующие изменения можно будет после обработки этого запроса.',
		noVehicles:
			'Сохраненные данные емкости автомобилей не найдены. Запустите адаптер и обновите список после создания объектов автомобилей.',
		loadError: 'Не удалось прочитать данные автомобиля через подключение Admin.',
		stale: 'Сохраненные переопределения или статус ожидающего запроса изменились во время редактирования. Перед сохранением загрузите данные заново, чтобы использовать актуальные значения.',
		invalidPair: 'Введите конечные значения не меньше 0; чистая емкость не должна превышать полную.',
		invalidValue: 'Введите конечное число не меньше 0.',
		help: 'Полная емкость — это вся батарея; полезная — доступная с завода емкость для расчета энергии. Рекламируемый размер часто указывает полную емкость. Сверяйте модель, год выпуска, рынок и вариант батареи; отдавайте предпочтение данным производителя с указанным типом емкости. Источники:',
		evdb: 'EV Database',
		adac: 'ADAC',
		saved: 'Адаптер подтвердил сохранение значений емкости.',
		effective: 'Определенные значения емкости',
		sourceManual: 'Задано вручную',
		sourceProfile: 'Автоматически сопоставленный профиль автомобиля',
		sourceUnresolved:
			'Найден возможный вариант автомобиля, но он не подтвержден; емкость автоматически не применялась.',
		sourceUnknown: 'Надежное автоматическое совпадение не найдено',
		sourceConflict: 'Значения емкости противоречат друг другу; эффективные значения не показаны.',
		sourceApi: 'Значение SAIC; смысл не подтвержден',
		rejected:
			'Адаптер отклонил изменение или обнаружил конфликт емкости. Ранее сохраненные значения оставлены без изменений.',
	},
	pt: {
		title: 'Capacidade da bateria por veículo',
		intro: 'As substituições são guardadas para cada veículo e continuam disponíveis quando o adaptador está parado. Introduza 0 para deteção automática.',
		profileMatches: 'Possíveis correspondências do veículo',
		selectProfile: 'Selecione uma possível correspondência',
		profileHelp:
			'Ao selecionar uma correspondência, os campos editáveis de capacidade bruta/líquida são preenchidos; os valores em falta passam a 0 (automático). Reveja-os e use “Guardar ambos os valores” para guardar. Só são apresentados perfis incluídos no adaptador.',
		refresh: 'Atualizar',
		reload: 'Descartar alterações e recarregar',
		save: 'Guardar ambos os valores',
		vehicle: 'Veículo',
		vin: 'VIN',
		gross: 'Capacidade bruta (kWh)',
		net: 'Capacidade útil / líquida (kWh)',
		automatic: '0 = automático',
		source: 'Origem',
		notAvailable: 'Indisponível',
		connectionMissing:
			'O adaptador não está ligado à nuvem SAIC. Os dados existentes continuam visíveis; novos pedidos serão processados no próximo arranque do adaptador.',
		stopped:
			'O adaptador está parado. Os valores guardados permanecem disponíveis; um pedido enviado será processado quando o adaptador iniciar.',
		pending:
			'Uma alteração de capacidade foi enviada e aguarda a confirmação do adaptador. Só poderá guardar outra alteração depois de esta ser processada.',
		noVehicles:
			'Não foram encontrados dados persistentes de capacidade. Inicie o adaptador e atualize depois de criar os objetos dos veículos.',
		loadError: 'Não foi possível ler os dados do veículo através da ligação Admin.',
		stale: 'As substituições guardadas ou o estado do pedido pendente mudaram durante a edição. Recarregue antes de guardar para usar os valores mais recentes.',
		invalidPair:
			'Introduza valores finitos iguais ou superiores a 0; a capacidade líquida não pode exceder a bruta.',
		invalidValue: 'Introduza um número finito igual ou superior a 0.',
		help: 'A capacidade bruta é a capacidade total do conjunto; a líquida é a capacidade utilizável de fábrica para estimativas de energia. Os valores anunciados são frequentemente brutos. Confirme modelo, ano, mercado e variante da bateria; prefira dados do fabricante que indiquem o tipo de capacidade. Fontes:',
		evdb: 'EV Database',
		adac: 'ADAC',
		saved: 'O adaptador confirmou que os valores de capacidade foram guardados.',
		effective: 'Capacidades identificadas',
		sourceManual: 'Definição manual',
		sourceProfile: 'Perfil do veículo identificado automaticamente',
		sourceUnresolved:
			'Possível correspondência, mas não confirmada; nenhuma capacidade foi aplicada automaticamente.',
		sourceUnknown: 'Nenhuma correspondência automática confiável',
		sourceConflict: 'Os valores de capacidade entram em conflito; nenhum valor efetivo é exibido.',
		sourceApi: 'Valor SAIC; significado não verificado',
		rejected:
			'O adaptador rejeitou a alteração ou detetou um conflito de capacidade. Os valores anteriormente guardados foram mantidos.',
	},
	nl: {
		title: 'Batterijcapaciteit per voertuig',
		intro: 'Overrides worden per voertuig opgeslagen en blijven beschikbaar wanneer de adapter is gestopt. Voer 0 in voor automatische detectie.',
		profileMatches: 'Mogelijke voertuigmatches',
		selectProfile: 'Selecteer een mogelijke match',
		profileHelp:
			'Als u een match selecteert, worden de bewerkbare bruto-/netto-invoervelden ingevuld; ontbrekende waarden worden 0 (automatisch). Controleer de waarden en sla ze op met “Beide waarden opslaan”. Alleen profielen die bij de adapter zijn inbegrepen, worden aangeboden.',
		refresh: 'Vernieuwen',
		reload: 'Wijzigingen verwerpen en opnieuw laden',
		save: 'Beide waarden opslaan',
		vehicle: 'Voertuig',
		vin: 'VIN',
		gross: 'Brutocapaciteit (kWh)',
		net: 'Bruikbare / nettocapaciteit (kWh)',
		automatic: '0 = automatisch',
		source: 'Bron',
		notAvailable: 'Niet beschikbaar',
		connectionMissing:
			'De adapter is niet verbonden met de SAIC-cloud. Bestaande voertuiggegevens blijven zichtbaar; nieuwe opdrachten worden bij de volgende start verwerkt.',
		stopped:
			'De adapter is gestopt. Opgeslagen waarden blijven beschikbaar; een ingediende opdracht wordt verwerkt zodra de adapter start.',
		pending:
			'Een capaciteitswijziging is verzonden en wacht op bevestiging door de adapter. U kunt een volgende wijziging opslaan zodra deze is verwerkt.',
		noVehicles:
			'Geen persistente voertuigcapaciteitsgegevens gevonden. Start de adapter en vernieuw nadat de voertuigobjecten zijn aangemaakt.',
		loadError: 'Voertuiggegevens konden niet via de Admin-verbinding worden gelezen.',
		stale: 'De opgeslagen overrides of de status van de wachtende opdracht zijn tijdens het bewerken gewijzigd. Laad opnieuw voordat u opslaat, zodat u de nieuwste waarden gebruikt.',
		invalidPair:
			'Voer eindige waarden van 0 of hoger in; de nettocapaciteit mag niet hoger zijn dan de brutocapaciteit.',
		invalidValue: 'Voer een eindig getal van 0 of hoger in.',
		help: 'Bruto is de volledige accucapaciteit; netto is de af-fabriek bruikbare capaciteit voor energie-inschattingen. Aangekondigde capaciteiten zijn vaak bruto. Controleer model, modeljaar, markt en batterijvariant; gebruik bij voorkeur fabrikantgegevens die het capaciteitstype noemen. Bronnen:',
		evdb: 'EV Database',
		adac: 'ADAC',
		saved: 'De adapter heeft bevestigd dat de capaciteitswaarden zijn opgeslagen.',
		effective: 'Vastgestelde capaciteiten',
		sourceManual: 'Handmatige instelling',
		sourceProfile: 'Automatisch gekoppeld voertuigprofiel',
		sourceUnresolved:
			'Mogelijke voertuigmatch, maar niet betrouwbaar bevestigd; er is geen capaciteit automatisch toegepast.',
		sourceUnknown: 'Geen betrouwbare automatische match',
		sourceConflict: 'Capaciteitswaarden spreken elkaar tegen; er worden geen effectieve waarden getoond.',
		sourceApi: 'SAIC-waarde; betekenis niet geverifieerd',
		rejected:
			'De adapter heeft de wijziging afgewezen of een capaciteitsconflict gevonden. De eerder opgeslagen waarden zijn behouden.',
	},
	fr: {
		title: 'Capacité de batterie par véhicule',
		intro: 'Les remplacements sont enregistrés pour chaque véhicule et restent disponibles lorsque l’adaptateur est arrêté. Saisissez 0 pour la détection automatique.',
		profileMatches: 'Correspondances possibles du véhicule',
		selectProfile: 'Sélectionner une correspondance possible',
		profileHelp:
			'La sélection d’une correspondance remplit les champs bruts/nets modifiables ; les valeurs manquantes deviennent 0 (automatique). Vérifiez-les puis utilisez « Enregistrer les deux valeurs » pour les enregistrer. Seuls les profils intégrés à l’adaptateur sont proposés.',
		refresh: 'Actualiser',
		reload: 'Annuler les modifications et recharger',
		save: 'Enregistrer les deux valeurs',
		vehicle: 'Véhicule',
		vin: 'VIN',
		gross: 'Capacité brute (kWh)',
		net: 'Capacité utile / nette (kWh)',
		automatic: '0 = automatique',
		source: 'Source',
		notAvailable: 'Indisponible',
		connectionMissing:
			'L’adaptateur n’est pas connecté au cloud SAIC. Les données existantes restent consultables ; les nouveaux changements seront traités au prochain démarrage.',
		stopped:
			'L’adaptateur est arrêté. Les valeurs enregistrées restent disponibles ; un changement envoyé sera traité au redémarrage.',
		pending:
			'Une modification de capacité a été envoyée et attend la confirmation de l’adaptateur. Vous pourrez enregistrer une autre modification après son traitement.',
		noVehicles:
			'Aucune donnée persistante de capacité trouvée. Démarrez l’adaptateur puis actualisez après la création des objets véhicule.',
		loadError: 'Impossible de lire les données du véhicule via la connexion Admin.',
		stale: 'Les remplacements enregistrés ou l’état de la demande en attente ont changé pendant la modification. Rechargez avant d’enregistrer pour utiliser les valeurs les plus récentes.',
		invalidPair:
			'Saisissez des valeurs finies supérieures ou égales à 0 ; la capacité nette ne peut pas dépasser la capacité brute.',
		invalidValue: 'Saisissez un nombre fini supérieur ou égal à 0.',
		help: 'La capacité brute correspond à la totalité du pack ; la capacité nette est celle utilisable d’usine pour estimer l’énergie. Les capacités annoncées sont souvent brutes. Vérifiez le modèle, l’année, le marché et la variante de batterie ; privilégiez les données constructeur qui précisent le type de capacité. Sources :',
		evdb: 'EV Database',
		adac: 'ADAC',
		saved: 'L’adaptateur a confirmé l’enregistrement des valeurs de capacité.',
		effective: 'Capacités déterminées',
		sourceManual: 'Valeur saisie manuellement',
		sourceProfile: 'Profil de véhicule associé automatiquement',
		sourceUnresolved:
			'Correspondance possible, mais non vérifiée ; aucune capacité n’a été appliquée automatiquement.',
		sourceUnknown: 'Aucune correspondance automatique fiable',
		sourceConflict: 'Les capacités sont contradictoires ; aucune valeur effective n’est affichée.',
		sourceApi: 'Valeur SAIC ; signification non vérifiée',
		rejected:
			'L’adaptateur a refusé la modification ou détecté un conflit de capacité. Les valeurs précédemment enregistrées ont été conservées.',
	},
	it: {
		title: 'Capacità della batteria per veicolo',
		intro: 'Le sostituzioni vengono salvate per ogni veicolo e restano disponibili quando l’adattatore è fermo. Inserire 0 per il rilevamento automatico.',
		profileMatches: 'Possibili corrispondenze del veicolo',
		selectProfile: 'Seleziona una possibile corrispondenza',
		profileHelp:
			'Selezionando una corrispondenza si compilano i campi modificabili lordo/netto; i valori mancanti diventano 0 (automatico). Verificare i valori e usare “Salva entrambi i valori” per salvarli. Sono proposti solo i profili inclusi nell’adattatore.',
		refresh: 'Aggiorna',
		reload: 'Annulla modifiche e ricarica',
		save: 'Salva entrambi i valori',
		vehicle: 'Veicolo',
		vin: 'VIN',
		gross: 'Capacità lorda (kWh)',
		net: 'Capacità utilizzabile / netta (kWh)',
		automatic: '0 = automatico',
		source: 'Fonte',
		notAvailable: 'Non disponibile',
		connectionMissing:
			'L’adattatore non è connesso al cloud SAIC. I dati esistenti sono consultabili; le nuove richieste saranno elaborate al prossimo avvio dell’adattatore.',
		stopped:
			'L’adattatore è fermo. I valori salvati restano disponibili; una richiesta inviata sarà elaborata al riavvio.',
		pending:
			'Una modifica della capacità è stata inviata ed è in attesa della conferma dell’adattatore. Sarà possibile salvare un’altra modifica dopo l’elaborazione.',
		noVehicles:
			'Nessun dato persistente sulla capacità dei veicoli. Avviare l’adattatore e aggiornare dopo la creazione degli oggetti veicolo.',
		loadError: 'Impossibile leggere i dati del veicolo tramite la connessione Admin.',
		stale: 'Le sostituzioni salvate o lo stato della richiesta in attesa sono cambiati durante la modifica. Ricaricare prima di salvare per usare i valori più recenti.',
		invalidPair: 'Inserire valori finiti maggiori o uguali a 0; la capacità netta non può superare quella lorda.',
		invalidValue: 'Inserire un numero finito maggiore o uguale a 0.',
		help: 'La capacità lorda è quella totale del pacco; la netta è quella utilizzabile dalla fabbrica per stimare l’energia. I valori pubblicizzati sono spesso lordi. Verificare modello, anno, mercato e variante della batteria; preferire dati del produttore che specifichino il tipo di capacità. Fonti:',
		evdb: 'EV Database',
		adac: 'ADAC',
		saved: 'L’adattatore ha confermato il salvataggio dei valori di capacità.',
		effective: 'Capacità determinate',
		sourceManual: 'Impostazione manuale',
		sourceProfile: 'Profilo del veicolo associato automaticamente',
		sourceUnresolved:
			'Possibile corrispondenza, ma non verificata; nessuna capacità è stata applicata automaticamente.',
		sourceUnknown: 'Nessuna corrispondenza automatica affidabile',
		sourceConflict: 'I valori della capacità sono in conflitto; non viene mostrato alcun valore effettivo.',
		sourceApi: 'Valore SAIC; significato non verificato',
		rejected:
			'L’adattatore ha rifiutato la modifica o rilevato un conflitto di capacità. I valori salvati in precedenza sono stati mantenuti.',
	},
	es: {
		title: 'Capacidad de batería por vehículo',
		intro: 'Las anulaciones se guardan para cada vehículo y siguen disponibles cuando el adaptador está detenido. Introduce 0 para la detección automática.',
		profileMatches: 'Posibles coincidencias del vehículo',
		selectProfile: 'Seleccionar una posible coincidencia',
		profileHelp:
			'Al seleccionar una coincidencia se rellenan los campos editables de capacidad bruta/neta; los valores que falten pasan a 0 (automático). Revísalos y usa «Guardar ambos valores» para guardarlos. Solo se ofrecen perfiles incluidos en el adaptador.',
		refresh: 'Actualizar',
		reload: 'Descartar cambios y volver a cargar',
		save: 'Guardar ambos valores',
		vehicle: 'Vehículo',
		vin: 'VIN',
		gross: 'Capacidad bruta (kWh)',
		net: 'Capacidad útil / neta (kWh)',
		automatic: '0 = automático',
		source: 'Origen',
		notAvailable: 'No disponible',
		connectionMissing:
			'El adaptador no está conectado a la nube SAIC. Los datos existentes siguen disponibles; los nuevos cambios se procesarán en el próximo inicio del adaptador.',
		stopped:
			'El adaptador está detenido. Los valores guardados siguen disponibles; un cambio enviado se procesará al iniciar el adaptador.',
		pending:
			'Se ha enviado un cambio de capacidad y está pendiente de confirmación del adaptador. Podrás guardar otro cambio cuando se haya procesado.',
		noVehicles:
			'No se encontraron datos persistentes de capacidad. Inicia el adaptador y actualiza cuando haya creado los objetos de vehículos.',
		loadError: 'No se pudieron leer los datos del vehículo mediante la conexión Admin.',
		stale: 'Las anulaciones guardadas o el estado de la solicitud pendiente cambiaron mientras editabas. Vuelve a cargar antes de guardar para usar los valores más recientes.',
		invalidPair: 'Introduce valores finitos iguales o mayores que 0; la capacidad neta no puede superar la bruta.',
		invalidValue: 'Introduce un número finito igual o mayor que 0.',
		help: 'La capacidad bruta es la capacidad total del paquete; la neta es la utilizable de fábrica para estimar la energía. Las capacidades anunciadas suelen ser brutas. Comprueba modelo, año, mercado y variante de batería; prioriza datos del fabricante que indiquen el tipo de capacidad. Fuentes:',
		evdb: 'EV Database',
		adac: 'ADAC',
		saved: 'El adaptador ha confirmado que se guardaron los valores de capacidad.',
		effective: 'Capacidades determinadas',
		sourceManual: 'Ajuste manual',
		sourceProfile: 'Perfil del vehículo identificado automáticamente',
		sourceUnresolved: 'Posible coincidencia, pero no verificada; no se aplicó ninguna capacidad automáticamente.',
		sourceUnknown: 'No hay una coincidencia automática fiable',
		sourceConflict: 'Los valores de capacidad son contradictorios; no se muestran valores efectivos.',
		sourceApi: 'Valor de SAIC; significado no verificado',
		rejected:
			'El adaptador rechazó el cambio o detectó un conflicto de capacidad. Se conservaron los valores guardados anteriormente.',
	},
	pl: {
		title: 'Pojemność akumulatora dla każdego pojazdu',
		intro: 'Nadpisania są zapisywane osobno dla każdego pojazdu i pozostają dostępne po zatrzymaniu adaptera. Wpisz 0, aby użyć wykrywania automatycznego.',
		profileMatches: 'Możliwe dopasowania pojazdu',
		selectProfile: 'Wybierz możliwe dopasowanie',
		profileHelp:
			'Wybranie dopasowania wypełnia edytowalne pola pojemności brutto/netto; brakujące wartości są ustawiane na 0 (automatycznie). Sprawdź wartości i zapisz je przyciskiem „Zapisz obie wartości”. Oferowane są tylko profile dołączone do adaptera.',
		refresh: 'Odśwież',
		reload: 'Odrzuć zmiany i wczytaj ponownie',
		save: 'Zapisz obie wartości',
		vehicle: 'Pojazd',
		vin: 'VIN',
		gross: 'Pojemność brutto (kWh)',
		net: 'Pojemność użyteczna / netto (kWh)',
		automatic: '0 = automatycznie',
		source: 'Źródło',
		notAvailable: 'Niedostępne',
		connectionMissing:
			'Adapter nie jest połączony z chmurą SAIC. Istniejące dane pozostają widoczne; nowe zlecenia zostaną przetworzone po następnym uruchomieniu adaptera.',
		stopped:
			'Adapter jest zatrzymany. Zapisane wartości są dostępne; wysłane zlecenie zostanie przetworzone po uruchomieniu.',
		pending:
			'Zmiana pojemności została wysłana i oczekuje na potwierdzenie adaptera. Kolejną zmianę można zapisać po przetworzeniu tej prośby.',
		noVehicles:
			'Nie znaleziono zapisanych danych o pojemności pojazdu. Uruchom adapter i odśwież po utworzeniu obiektów pojazdów.',
		loadError: 'Nie można odczytać danych pojazdu przez połączenie Admin.',
		stale: 'Zapisane nadpisania lub stan oczekującego zlecenia zmieniły się podczas edycji. Wczytaj dane ponownie przed zapisem, aby użyć najnowszych wartości.',
		invalidPair: 'Wprowadź skończone wartości większe lub równe 0; pojemność netto nie może przekraczać brutto.',
		invalidValue: 'Wprowadź skończoną liczbę większą lub równą 0.',
		help: 'Pojemność brutto oznacza cały akumulator; netto to pojemność użyteczna od nowości, stosowana do szacowania energii. Reklamowane wartości często są brutto. Sprawdź model, rok, rynek i wariant baterii; preferuj dane producenta określające rodzaj pojemności. Źródła:',
		evdb: 'EV Database',
		adac: 'ADAC',
		saved: 'Adapter potwierdził zapisanie wartości pojemności.',
		effective: 'Ustalone pojemności',
		sourceManual: 'Ustawienie ręczne',
		sourceProfile: 'Automatycznie dopasowany profil pojazdu',
		sourceUnresolved: 'Możliwe dopasowanie, ale niepotwierdzone; pojemność nie została zastosowana automatycznie.',
		sourceUnknown: 'Brak wiarygodnego automatycznego dopasowania',
		sourceConflict: 'Wartości pojemności są sprzeczne; nie wyświetlono wartości efektywnych.',
		sourceApi: 'Wartość SAIC; znaczenie niezweryfikowane',
		rejected:
			'Adapter odrzucił zmianę lub wykrył konflikt pojemności. Poprzednio zapisane wartości zostały zachowane.',
	},
	uk: {
		title: 'Ємність акумулятора для кожного автомобіля',
		intro: 'Перевизначення зберігаються окремо для кожного автомобіля та доступні, навіть коли адаптер зупинено. Введіть 0 для автоматичного визначення.',
		profileMatches: 'Можливі варіанти автомобіля',
		selectProfile: 'Виберіть можливий варіант',
		profileHelp:
			'Вибір варіанта заповнює редаговані поля повної та корисної ємності; відсутні значення встановлюються в 0 (автоматично). Перевірте їх і збережіть кнопкою «Зберегти обидва значення». Пропонуються лише профілі, вбудовані в адаптер.',
		refresh: 'Оновити',
		reload: 'Скасувати зміни та завантажити знову',
		save: 'Зберегти обидва значення',
		vehicle: 'Автомобіль',
		vin: 'VIN',
		gross: 'Повна ємність (кВт·год)',
		net: 'Корисна / чиста ємність (кВт·год)',
		automatic: '0 = автоматично',
		source: 'Джерело',
		notAvailable: 'Недоступно',
		connectionMissing:
			'Адаптер не підключений до хмари SAIC. Наявні дані доступні для перегляду; нові запити буде оброблено після наступного запуску адаптера.',
		stopped:
			'Адаптер зупинено. Збережені значення доступні; надісланий запит буде оброблено після запуску адаптера.',
		pending:
			'Зміну ємності надіслано, вона очікує підтвердження адаптера. Зберегти наступну зміну можна буде після обробки цього запиту.',
		noVehicles:
			'Збережених даних ємності автомобілів не знайдено. Запустіть адаптер і оновіть після створення об’єктів автомобілів.',
		loadError: 'Не вдалося прочитати дані автомобіля через з’єднання Admin.',
		stale: 'Збережені перевизначення або стан запиту, що очікує, змінилися під час редагування. Перед збереженням завантажте дані знову, щоб використовувати актуальні значення.',
		invalidPair: 'Введіть скінченні значення не менше 0; чиста ємність не може перевищувати повну.',
		invalidValue: 'Введіть скінченне число не менше 0.',
		help: 'Повна ємність — це весь акумулятор; корисна — заводська ємність, доступна для розрахунку енергії. Рекламовані значення часто є повними. Зіставляйте модель, рік, ринок і варіант батареї; надавайте перевагу даним виробника із зазначеним типом ємності. Джерела:',
		evdb: 'EV Database',
		adac: 'ADAC',
		saved: 'Адаптер підтвердив збереження значень ємності.',
		effective: 'Визначені ємності',
		sourceManual: 'Встановлено вручну',
		sourceProfile: 'Автоматично зіставлений профіль автомобіля',
		sourceUnresolved: 'Можливий збіг, але його не підтверджено; ємність не застосовано автоматично.',
		sourceUnknown: 'Немає надійного автоматичного збігу',
		sourceConflict: 'Значення ємності суперечливі; ефективні значення не показано.',
		sourceApi: 'Значення SAIC; його зміст не перевірено',
		rejected: 'Адаптер відхилив зміну або виявив конфлікт ємності. Попередні збережені значення залишено без змін.',
	},
	'zh-cn': {
		title: '每辆车的电池容量',
		intro: '容量覆盖值按车辆单独保存，适配器停止时仍可读取。输入 0 表示自动检测。',
		profileMatches: '可能的车辆匹配项',
		selectProfile: '选择可能的匹配项',
		profileHelp:
			'选择匹配项会填入可编辑的总容量/净容量字段；缺失值设为 0（自动）。请检查数值，然后使用“保存两项数值”按钮保存。这里只提供适配器内置的配置。',
		refresh: '刷新',
		reload: '放弃修改并重新加载',
		save: '保存两项数值',
		vehicle: '车辆',
		vin: 'VIN',
		gross: '总容量 (kWh)',
		net: '可用 / 净容量 (kWh)',
		automatic: '0 = 自动',
		source: '来源',
		notAvailable: '不可用',
		connectionMissing: '适配器未连接到 SAIC 云。仍可查看已有车辆数据；新的提交将在适配器下次启动时处理。',
		stopped: '适配器已停止。已保存的数值仍可读取；提交将在适配器启动后处理。',
		pending: '容量更改已提交，正在等待适配器确认。处理完成后才能保存下一项更改。',
		noVehicles: '未找到已保存的车辆容量数据。启动适配器并在车辆对象创建后刷新。',
		loadError: '无法通过 Admin 连接读取车辆数据。',
		stale: '编辑期间，已保存的覆盖值或待处理请求状态发生了变化。保存前请重新加载，以使用最新数值。',
		invalidPair: '请输入大于或等于 0 的有限数值；净容量不能大于总容量。',
		invalidValue: '请输入大于或等于 0 的有限数字。',
		help: '总容量是整个电池组的容量；净容量是出厂可用、用于能量估算的容量。宣传容量通常是总容量。请核对车型、年款、市场和电池版本；优先使用明确标注容量类型的厂家资料。参考来源：',
		evdb: 'EV Database',
		adac: 'ADAC',
		saved: '适配器已确认保存容量数值。',
		effective: '已确定的容量',
		sourceManual: '手动设置',
		sourceProfile: '自动匹配的车辆配置',
		sourceUnresolved: '找到可能的车型，但尚未确认，因此未自动应用容量。',
		sourceUnknown: '未找到可靠的自动匹配',
		sourceConflict: '容量数值存在冲突，未显示有效值。',
		sourceApi: 'SAIC 数值；含义未经验证',
		rejected: '适配器拒绝了更改或检测到容量冲突。已保留之前保存的数值。',
	},
};

const statFields = [
	'batteryCapacityGross',
	'batteryCapacityNet',
	'totalBatteryCapacityGross',
	'totalBatteryCapacityNet',
	'totalBatteryCapacity',
	'batteryCapacityGrossSource',
	'batteryCapacityNetSource',
	'batteryCapacityProfileCandidates',
	'totalBatteryCapacityGrossSource',
	'totalBatteryCapacityNetSource',
	'batteryCapacitySource',
	'batteryCapacityGrossOverride',
	'batteryCapacityNetOverride',
	'batteryCapacityOverride',
	'batteryCapacityOverridesCommit',
	'batteryCapacityOverrideError',
];
const valueOf = (state: AdminState): unknown => state?.val;
const toDisplay = (value: unknown): string => {
	if (value === null || value === undefined || value === '') {
		return '—';
	}
	if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
		return String(value);
	}
	const localized =
		value && typeof value === 'object'
			? ((value as Record<string, unknown>)[I18n.getLanguage()] ?? (value as Record<string, unknown>).en)
			: undefined;
	if (typeof localized === 'string' || typeof localized === 'number') {
		return String(localized);
	}
	return JSON.stringify(value) ?? '—';
};
const numberDraft = (value: unknown): string =>
	typeof value === 'number' && Number.isFinite(value) ? String(value) : '0';
const sameValue = (left: unknown, right: unknown): boolean => Object.is(left, right);
const profileCandidateLabel = (candidate: CapacityProfileCandidate): string =>
	[candidate.model, candidate.variant, candidate.modelYear]
		.filter((value): value is string => Boolean(value))
		.join(' · ');

const parseProfileCandidates = (value: unknown): CapacityProfileCandidate[] => {
	if (typeof value !== 'string') {
		return [];
	}
	try {
		const parsed: unknown = JSON.parse(value);
		return Array.isArray(parsed)
			? parsed.filter((candidate): candidate is CapacityProfileCandidate => {
					if (typeof candidate !== 'object' || candidate === null) {
						return false;
					}
					const item = candidate as Record<string, unknown>;
					const validCapacity = (capacity: unknown): capacity is number | null | undefined =>
						capacity === null ||
						capacity === undefined ||
						(typeof capacity === 'number' && Number.isFinite(capacity) && capacity >= 0);
					return (
						typeof item.id === 'string' &&
						(item.model === null || typeof item.model === 'string') &&
						(item.variant === null || typeof item.variant === 'string') &&
						(item.market === null || typeof item.market === 'string') &&
						(item.modelYear === null || typeof item.modelYear === 'string') &&
						typeof item.sourceUrl === 'string' &&
						validCapacity(item.grossCapacityKwh) &&
						validCapacity(item.netCapacityKwh) &&
						((typeof item.grossCapacityKwh === 'number' && item.grossCapacityKwh > 0) ||
							(typeof item.netCapacityKwh === 'number' && item.netCapacityKwh > 0))
					);
				})
			: [];
	} catch {
		return [];
	}
};

/** Admin component for reading and updating persisted per-vehicle battery overrides. */
export default class VehicleBatteryCapacity extends ConfigGeneric<ConfigGenericProps, BatteryCapacityState> {
	private pollTimer: ReturnType<typeof setInterval> | undefined;
	private disposed = false;
	private loadSequence = 0;
	private loadInFlight = false;
	private reloadQueued = false;
	private readonly submittedCommits = new Map<string, { payload: string; gross: number; net: number }>();

	/**
	 * Initialize UI-only loading and edit state.
	 *
	 * @param props JSON Config props, including the Admin socket context.
	 */
	constructor(props: ConfigGenericProps) {
		super(props);
		this.state = {
			...this.state,
			vehicles: [],
			loading: true,
			saving: null,
			error: '',
			connection: null,
			adapterAlive: null,
			noVehicles: false,
			validation: {},
		};
	}

	/** Load persisted states and periodically detect acknowledgements or concurrent updates. */
	async componentDidMount(): Promise<void> {
		await super.componentDidMount();
		await this.loadVehicles(true);
		if (!this.disposed) {
			this.pollTimer = setInterval(() => void this.loadVehicles(false), 5000);
		}
	}

	/** Stop the polling timer when the Admin component closes. */
	componentWillUnmount(): void {
		this.disposed = true;
		if (this.pollTimer) {
			clearInterval(this.pollTimer);
		}
		super.componentWillUnmount();
	}

	/** Return the Admin connection and selected instance supplied by JSON Config. */
	private get adminContext(): ConfigGenericProps['oContext'] {
		return this.props.oContext;
	}

	/**
	 * Translate a component label using the active Admin locale.
	 *
	 * @param key Message identifier to translate.
	 */
	private text(key: MessageKey): string {
		const lang = I18n.getLanguage().toLowerCase();
		return (messages[lang] ?? messages[lang.split('-')[0]] ?? messages.en)[key];
	}

	/**
	 * Read one vehicle's effective capacity, overrides, and persistent commit state.
	 *
	 * @param id Stable ioBroker vehicle object ID.
	 * @param namespace Fully qualified adapter instance namespace.
	 */
	private async readVehicle(id: string, namespace: string): Promise<Vehicle> {
		const root = `${namespace}vehicles.${id}`;
		const stats = `${root}.status.charging.statistics`;
		const stateIds = [
			...statFields.map(field => `${stats}.${field}`),
			`${root}.vin`,
			`${root}.modelName`,
			`${root}.brandName`,
		];
		const states = await Promise.all(stateIds.map(stateId => this.adminContext.socket.getState(stateId)));
		const byName = new Map(
			stateIds.map((stateId, index) => [
				stateId.startsWith(`${stats}.`) ? stateId.slice(stats.length + 1) : stateId.slice(root.length + 1),
				states[index],
			]),
		);
		const grossOverride = valueOf(byName.get('batteryCapacityGrossOverride') ?? null);
		const netOverride = valueOf(
			byName.get('batteryCapacityNetOverride') ?? byName.get('batteryCapacityOverride') ?? null,
		);
		const commit = byName.get('batteryCapacityOverridesCommit') ?? null;
		const capacityError = Boolean(valueOf(byName.get('batteryCapacityOverrideError') ?? null));
		const grossSource = valueOf(
			byName.get('batteryCapacityGrossSource') ??
				byName.get('totalBatteryCapacityGrossSource') ??
				byName.get('batteryCapacitySource') ??
				null,
		);
		const netSource = valueOf(
			byName.get('batteryCapacityNetSource') ??
				byName.get('totalBatteryCapacityNetSource') ??
				byName.get('batteryCapacitySource') ??
				null,
		);
		const gross = valueOf(byName.get('batteryCapacityGross') ?? byName.get('totalBatteryCapacityGross') ?? null);
		const net = valueOf(
			byName.get('batteryCapacityNet') ??
				byName.get('totalBatteryCapacityNet') ??
				byName.get('totalBatteryCapacity') ??
				null,
		);
		const profileCandidates = parseProfileCandidates(
			valueOf(byName.get('batteryCapacityProfileCandidates') ?? null),
		);
		const device = await this.adminContext.socket.getObject(root);
		const docName = toDisplay(device?.common?.name);
		const vinValue = valueOf(byName.get('vin') ?? null);
		const vin = typeof vinValue === 'string' ? vinValue : id;
		const modelName = valueOf(byName.get('modelName') ?? null);
		const brandName = valueOf(byName.get('brandName') ?? null);
		const fallbackName = [brandName, modelName].filter(value => typeof value === 'string' && value).join(' ');
		const displayName = fallbackName || (docName !== '—' && docName !== 'Vehicle' ? docName : this.text('vehicle'));
		const pending = commit?.ack === false;
		const existing = this.state.vehicles.find(vehicle => vehicle.id === id);
		const persistedValuesChanged =
			existing &&
			(!sameValue(existing.grossOverride, grossOverride) ||
				!sameValue(existing.netOverride, netOverride) ||
				!sameValue(existing.commit?.val, commit?.val) ||
				existing.commit?.ack !== commit?.ack);
		const dirty = existing
			? existing.pending
				? existing.dirty
				: existing.grossDraft !== numberDraft(existing.grossOverride) ||
					existing.netDraft !== numberDraft(existing.netOverride)
			: false;
		const hasSelectedCandidate = Boolean(existing?.selectedCandidateId);
		const selectedCandidateId =
			existing && profileCandidates.some(candidate => candidate.id === existing.selectedCandidateId)
				? existing.selectedCandidateId
				: '';
		const stale = existing
			? existing.stale || ((dirty || hasSelectedCandidate) && Boolean(persistedValuesChanged))
			: false;
		return {
			id,
			vin,
			displayName,
			gross: { value: gross, source: grossSource },
			net: { value: net, source: netSource },
			grossOverride,
			netOverride,
			commit,
			capacityError,
			profileCandidates,
			selectedCandidateId,
			dirty,
			stale,
			grossDraft: existing && (dirty || pending) ? existing.grossDraft : numberDraft(grossOverride),
			netDraft: existing && (dirty || pending) ? existing.netDraft : numberDraft(netOverride),
			pending,
		};
	}

	private async loadVehicles(initial: boolean): Promise<void> {
		if (this.disposed) {
			return;
		}
		if (this.loadInFlight) {
			this.reloadQueued = true;
			return;
		}
		this.loadInFlight = true;
		const sequence = ++this.loadSequence;
		if (initial) {
			this.setState({ loading: true, error: '' });
		}
		try {
			const instance = this.adminContext.instance;
			const namespace = `${this.adminContext.adapterName}.${instance}.`;
			const prefix = `${namespace}vehicles.`;
			const [stateObjects, alive, connection] = await Promise.all([
				this.adminContext.socket.getObjectViewSystem('state', prefix, `${prefix}\uffff`),
				this.adminContext.socket.getState(`system.adapter.${this.adminContext.adapterName}.${instance}.alive`),
				this.adminContext.socket.getState(`${namespace}info.connection`),
			]);
			const vehicleIds = new Set<string>();
			for (const fullId of Object.keys(stateObjects)) {
				if (!fullId.startsWith(prefix)) {
					continue;
				}
				const match = fullId
					.slice(namespace.length)
					.match(/^vehicles\.([^.]+)\.status\.charging\.statistics\./);
				if (match) {
					vehicleIds.add(match[1]);
				}
			}
			const vehicles = await Promise.all(
				[...vehicleIds].sort().map(async id => {
					return this.readVehicle(id, namespace);
				}),
			);
			if (this.disposed || sequence !== this.loadSequence) {
				return;
			}
			this.setState({
				vehicles,
				noVehicles: vehicles.length === 0,
				loading: false,
				error: '',
				adapterAlive: alive?.val === true,
				connection: typeof connection?.val === 'boolean' ? connection.val : null,
			});
		} catch (error) {
			if (this.disposed || sequence !== this.loadSequence) {
				return;
			}
			this.setState({ loading: false, error: error instanceof Error ? error.message : this.text('loadError') });
		} finally {
			this.loadInFlight = false;
			if (this.reloadQueued && !this.disposed) {
				this.reloadQueued = false;
				void this.loadVehicles(false);
			}
		}
	}

	private updateDraft = (vehicleId: string, field: 'grossDraft' | 'netDraft', value: string): void => {
		this.submittedCommits.delete(vehicleId);
		this.setState(state => ({
			vehicles: state.vehicles.map(vehicle => {
				if (vehicle.id !== vehicleId) {
					return vehicle;
				}
				const grossDraft = field === 'grossDraft' ? value : vehicle.grossDraft;
				const netDraft = field === 'netDraft' ? value : vehicle.netDraft;
				return {
					...vehicle,
					grossDraft,
					netDraft,
					selectedCandidateId: '',
					dirty:
						grossDraft !== numberDraft(vehicle.grossOverride) ||
						netDraft !== numberDraft(vehicle.netOverride),
				};
			}),
			validation: { ...state.validation, [vehicleId]: '' },
		}));
	};

	private selectCandidate = (vehicleId: string, selectedCandidateId: string): void => {
		this.submittedCommits.delete(vehicleId);
		this.setState(state => ({
			vehicles: state.vehicles.map(vehicle => {
				if (vehicle.id !== vehicleId) {
					return vehicle;
				}
				const candidate = vehicle.profileCandidates.find(item => item.id === selectedCandidateId);
				if (!candidate) {
					return { ...vehicle, selectedCandidateId };
				}
				const grossDraft = String(candidate.grossCapacityKwh ?? 0);
				const netDraft = String(candidate.netCapacityKwh ?? 0);
				return {
					...vehicle,
					selectedCandidateId,
					grossDraft,
					netDraft,
					dirty:
						grossDraft !== numberDraft(vehicle.grossOverride) ||
						netDraft !== numberDraft(vehicle.netOverride),
				};
			}),
			validation: { ...state.validation, [vehicleId]: '' },
		}));
	};

	private reloadVehicle = async (vehicleId: string): Promise<void> => {
		this.submittedCommits.delete(vehicleId);
		const current = this.state.vehicles.find(vehicle => vehicle.id === vehicleId);
		if (!current) {
			return;
		}
		try {
			const namespace = `${this.adminContext.adapterName}.${this.adminContext.instance}.`;
			const vehicle = await this.readVehicle(vehicleId, namespace);
			if (this.disposed) {
				return;
			}
			this.setState(state => ({
				vehicles: state.vehicles.map(item =>
					item.id === vehicleId
						? {
								...vehicle,
								grossDraft: numberDraft(vehicle.grossOverride),
								netDraft: numberDraft(vehicle.netOverride),
								selectedCandidateId: '',
								stale: false,
								dirty: false,
							}
						: item,
				),
				validation: { ...state.validation, [vehicleId]: '' },
			}));
		} catch (error) {
			this.setState({ error: error instanceof Error ? error.message : this.text('loadError') });
		}
	};

	private submit = async (vehicle: Vehicle): Promise<void> => {
		const gross = vehicle.grossDraft.trim() === '' ? Number.NaN : Number(vehicle.grossDraft);
		const net = vehicle.netDraft.trim() === '' ? Number.NaN : Number(vehicle.netDraft);
		if (!Number.isFinite(gross) || gross < 0 || !Number.isFinite(net) || net < 0) {
			this.setState(state => ({ validation: { ...state.validation, [vehicle.id]: this.text('invalidValue') } }));
			return;
		}
		if (gross > 0 && net > 0 && net > gross) {
			this.setState(state => ({ validation: { ...state.validation, [vehicle.id]: this.text('invalidPair') } }));
			return;
		}
		if (vehicle.stale) {
			this.setState(state => ({ validation: { ...state.validation, [vehicle.id]: this.text('stale') } }));
			return;
		}
		if (vehicle.pending) {
			return;
		}
		const stateId = `${this.adminContext.adapterName}.${this.adminContext.instance}.vehicles.${vehicle.id}.status.charging.statistics.batteryCapacityOverridesCommit`;
		this.setState({ saving: vehicle.id });
		try {
			const submitted = JSON.stringify({ gross, net });
			await this.adminContext.socket.setState(stateId, { val: submitted, ack: false });
			if (!this.disposed) {
				this.submittedCommits.set(vehicle.id, { payload: submitted, gross, net });
				// Ignore reads started before this write; a queued refresh will read its acknowledgement.
				this.loadSequence += 1;

				this.setState(
					state => ({
						saving: null,
						vehicles: state.vehicles.map(item =>
							item.id === vehicle.id
								? {
										...item,
										grossDraft: String(gross),
										netDraft: String(net),
										selectedCandidateId: '',
										dirty: false,
										pending: true,
										commit: { val: submitted, ack: false },
									}
								: item,
						),
						validation: { ...state.validation, [vehicle.id]: this.text('saved') },
					}),
					() => void this.loadVehicles(false),
				);
			}
		} catch (error) {
			if (!this.disposed) {
				this.setState({ saving: null, error: error instanceof Error ? error.message : this.text('loadError') });
			}
		}
	};

	/**
	 * Render persisted values, editable overrides, status messages, and commit controls.
	 *
	 * @param _error JSON Config validation message.
	 * @param _disabled Whether the custom field is disabled.
	 */
	renderItem(_error: string, _disabled: boolean): React.JSX.Element {
		const t = (key: MessageKey): string => this.text(key);
		const saving = this.state.saving;
		return (
			<Box sx={{ maxWidth: 1050, p: 1 }}>
				<Stack spacing={2}>
					<Box>
						<Typography variant="h5">{t('title')}</Typography>
						<Typography color="text.secondary">{t('intro')}</Typography>
					</Box>
					<Stack
						direction="row"
						spacing={1}
					>
						<Button
							variant="outlined"
							onClick={() => void this.loadVehicles(true)}
							disabled={this.state.loading}
						>
							{this.state.loading ? (
								<CircularProgress
									size={18}
									sx={{ mr: 1 }}
								/>
							) : null}
							{t('refresh')}
						</Button>
					</Stack>
					{this.state.adapterAlive === false ? <Alert severity="warning">{t('stopped')}</Alert> : null}
					{this.state.connection !== true ? <Alert severity="info">{t('connectionMissing')}</Alert> : null}
					{this.state.error ? (
						<Alert severity="error">
							{t('loadError')} {this.state.error}
						</Alert>
					) : null}
					{this.state.noVehicles ? <Alert severity="info">{t('noVehicles')}</Alert> : null}
					{this.state.vehicles.map(vehicle => {
						const grossNumber = vehicle.grossDraft.trim() === '' ? Number.NaN : Number(vehicle.grossDraft);
						const netNumber = vehicle.netDraft.trim() === '' ? Number.NaN : Number(vehicle.netDraft);
						const pairValid =
							Number.isFinite(grossNumber) &&
							grossNumber >= 0 &&
							Number.isFinite(netNumber) &&
							netNumber >= 0 &&
							(grossNumber === 0 || netNumber === 0 || netNumber <= grossNumber);
						const pairError =
							!Number.isFinite(grossNumber) ||
							grossNumber < 0 ||
							!Number.isFinite(netNumber) ||
							netNumber < 0
								? t('invalidValue')
								: grossNumber > 0 && netNumber > 0 && netNumber > grossNumber
									? t('invalidPair')
									: '';
						const grossSourceValue = toDisplay(vehicle.gross.source);
						const netSourceValue = toDisplay(vehicle.net.source);
						const grossSource = getCapacitySourcePresentation(vehicle.gross.source);
						const netSource = getCapacitySourcePresentation(vehicle.net.source);
						const sameCapacitySource = grossSourceValue === netSourceValue;
						const sourceRows = sameCapacitySource
							? [{ label: null, source: grossSource }]
							: [
									{ label: 'gross' as const, source: grossSource },
									{ label: 'net' as const, source: netSource },
								];
						const displayCapacity = (value: unknown): string =>
							typeof value === 'number' && Number.isFinite(value) ? String(value) : t('notAvailable');
						const submitted = this.submittedCommits.get(vehicle.id);
						const validation =
							this.state.validation[vehicle.id] || (vehicle.dirty && !pairValid ? pairError : '');
						const canSave =
							vehicle.dirty && pairValid && !vehicle.stale && !vehicle.pending && saving !== vehicle.id;
						const selectedCandidate = vehicle.profileCandidates.find(
							candidate => candidate.id === vehicle.selectedCandidateId,
						);
						const formatCandidateCapacity = (value: number | null | undefined): string =>
							value === null || value === undefined || value === 0 ? t('automatic') : String(value);
						return (
							<Card
								key={vehicle.id}
								variant="outlined"
								sx={{ width: '100%', maxWidth: 1080, minWidth: 0, mx: 'auto' }}
							>
								<CardContent
									sx={{
										p: { xs: 1.5, sm: 2.5 },
										'&:last-child': { pb: { xs: 1.5, sm: 2.5 } },
									}}
								>
									<Stack
										spacing={2}
										sx={{ minWidth: 0 }}
									>
										<Box>
											<Typography variant="h6">{vehicle.displayName}</Typography>
											<Typography
												variant="body2"
												color="text.secondary"
											>
												{t('vehicle')}: {vehicle.id} · {t('vin')}: {vehicle.vin}
											</Typography>
										</Box>
										<Stack spacing={0.5}>
											<Typography>
												{t('effective')}: {t('gross')} {displayCapacity(vehicle.gross.value)} ·{' '}
												{t('net')} {displayCapacity(vehicle.net.value)}
											</Typography>
											{sourceRows.map(row => (
												<Box key={row.label ?? 'shared'}>
													<Typography
														variant="body2"
														color="text.secondary"
													>
														{row.label ? `${t(row.label)} (${t('source')})` : t('source')}:{' '}
														{t(row.source.key)}
													</Typography>
													{row.source.url ? (
														<Link
															href={row.source.url}
															target="_blank"
															rel="noreferrer"
														>
															{row.source.url.includes('ev-database.org')
																? t('evdb')
																: t('source')}
														</Link>
													) : null}
												</Box>
											))}
										</Stack>
										{vehicle.profileCandidates.length > 0 ? (
											<Stack
												spacing={1}
												sx={{ minWidth: 0 }}
											>
												<Typography
													id={`battery-profile-label-${vehicle.id}`}
													component="label"
													htmlFor={`battery-profile-${vehicle.id}`}
													variant="body2"
													sx={{ fontWeight: 500 }}
												>
													{t('profileMatches')}
												</Typography>
												<Box sx={{ minWidth: 0 }}>
													<TextField
														id={`battery-profile-${vehicle.id}`}
														select
														value={vehicle.selectedCandidateId}
														onChange={event =>
															this.selectCandidate(vehicle.id, event.target.value)
														}
														sx={{ minWidth: 0 }}
														slotProps={{
															select: {
																displayEmpty: true,
																labelId: `battery-profile-label-${vehicle.id}`,
																renderValue: value => {
																	const candidate = vehicle.profileCandidates.find(
																		item => item.id === String(value),
																	);
																	return (
																		<Typography
																			component="span"
																			color={
																				candidate
																					? 'text.primary'
																					: 'text.secondary'
																			}
																			noWrap
																		>
																			{candidate
																				? profileCandidateLabel(candidate)
																				: t('selectProfile')}
																		</Typography>
																	);
																},
																MenuProps: {
																	slotProps: {
																		paper: {
																			sx: { maxWidth: 'calc(100vw - 32px)' },
																		},
																	},
																},
															},
														}}
														fullWidth
													>
														<MenuItem
															value=""
															disabled
														>
															{t('selectProfile')}
														</MenuItem>
														{vehicle.profileCandidates.map(candidate => (
															<MenuItem
																key={candidate.id}
																value={candidate.id}
																sx={{
																	alignItems: 'flex-start',
																	py: 1.25,
																	whiteSpace: 'normal',
																}}
															>
																<Stack
																	spacing={0.5}
																	sx={{ width: '100%', minWidth: 0 }}
																>
																	<Typography
																		variant="body2"
																		sx={{
																			fontWeight: 600,
																			overflowWrap: 'anywhere',
																			whiteSpace: 'normal',
																		}}
																	>
																		{profileCandidateLabel(candidate)}
																	</Typography>
																	{candidate.market ? (
																		<Typography
																			variant="caption"
																			color="text.secondary"
																		>
																			{candidate.market}
																		</Typography>
																	) : null}
																	<Stack
																		direction={{ xs: 'column', sm: 'row' }}
																		spacing={{ xs: 0, sm: 2 }}
																		sx={{ minWidth: 0 }}
																	>
																		<Typography variant="caption">
																			{t('gross')}:{' '}
																			{formatCandidateCapacity(
																				candidate.grossCapacityKwh,
																			)}
																		</Typography>
																		<Typography variant="caption">
																			{t('net')}:{' '}
																			{formatCandidateCapacity(
																				candidate.netCapacityKwh,
																			)}
																		</Typography>
																	</Stack>
																</Stack>
															</MenuItem>
														))}
													</TextField>
												</Box>
												<Typography
													variant="body2"
													color="text.secondary"
												>
													{t('profileHelp')}
												</Typography>
												{selectedCandidate?.sourceUrl ? (
													<Link
														href={selectedCandidate.sourceUrl}
														target="_blank"
														rel="noreferrer"
													>
														{selectedCandidate.sourceUrl.includes('ev-database.org')
															? t('evdb')
															: t('source')}
													</Link>
												) : null}
											</Stack>
										) : null}
										<Divider />
										<Stack
											direction={{ xs: 'column', md: 'row' }}
											spacing={2}
										>
											<TextField
												type="number"
												label={t('gross')}
												value={vehicle.grossDraft}
												onChange={event =>
													this.updateDraft(vehicle.id, 'grossDraft', event.target.value)
												}
												slotProps={{ htmlInput: { min: 0, step: 'any' } }}
												helperText={t('automatic')}
												fullWidth
											/>
											<TextField
												type="number"
												label={t('net')}
												value={vehicle.netDraft}
												onChange={event =>
													this.updateDraft(vehicle.id, 'netDraft', event.target.value)
												}
												slotProps={{ htmlInput: { min: 0, step: 'any' } }}
												helperText={t('automatic')}
												fullWidth
											/>
										</Stack>
										<Typography
											variant="body2"
											color="text.secondary"
										>
											{t('help')}{' '}
											<Link
												href="https://ev-database.org/"
												target="_blank"
												rel="noreferrer"
											>
												{t('evdb')}
											</Link>{' '}
											·{' '}
											<Link
												href="https://www.adac.de/rund-ums-fahrzeug/elektromobilitaet/"
												target="_blank"
												rel="noreferrer"
											>
												{t('adac')}
											</Link>
										</Typography>
										{vehicle.capacityError ? <Alert severity="error">{t('rejected')}</Alert> : null}
										{vehicle.pending ? <Alert severity="info">{t('pending')}</Alert> : null}
										{vehicle.stale ? <Alert severity="warning">{t('stale')}</Alert> : null}
										{validation && validation !== t('saved') ? (
											<Alert severity="error">{validation}</Alert>
										) : null}
										{validation === t('saved') &&
										!vehicle.pending &&
										vehicle.commit?.ack === true &&
										submitted &&
										vehicle.commit.val === submitted.payload &&
										vehicle.grossOverride === submitted.gross &&
										vehicle.netOverride === submitted.net &&
										!vehicle.capacityError ? (
											<Alert severity="success">{validation}</Alert>
										) : null}
										<Stack
											direction="row"
											spacing={1}
										>
											<Button
												variant="contained"
												onClick={() => void this.submit(vehicle)}
												disabled={!canSave}
											>
												{saving === vehicle.id ? (
													<CircularProgress
														size={18}
														sx={{ mr: 1 }}
													/>
												) : null}
												{t('save')}
											</Button>
											<Button
												variant="outlined"
												onClick={() => void this.reloadVehicle(vehicle.id)}
												disabled={saving === vehicle.id}
											>
												{t('reload')}
											</Button>
										</Stack>
									</Stack>
								</CardContent>
							</Card>
						);
					})}
				</Stack>
			</Box>
		);
	}
}
