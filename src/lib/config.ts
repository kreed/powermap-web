export const config = {
	tilesUrl: import.meta.env.PUBLIC_TILES_URL || '/tiles/power/{z}/{x}/{y}',
	historyUrl: import.meta.env.PUBLIC_HISTORY_URL || '/tiles/history/{z}/{x}/{y}',
	circuitsUrl: import.meta.env.PUBLIC_CIRCUITS_URL || '/tiles/circuits/{z}/{x}/{y}',
	imageryUrl:
		import.meta.env.PUBLIC_IMAGERY_URL ||
		'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
	imageryAttribution:
		import.meta.env.PUBLIC_IMAGERY_ATTRIBUTION ||
		'© Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
};
