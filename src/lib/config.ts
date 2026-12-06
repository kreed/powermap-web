export const config = {
	tilesUrl: import.meta.env.PUBLIC_TILES_URL || '/tiles/power/{z}/{x}/{y}',
	imageryUrl:
		import.meta.env.PUBLIC_IMAGERY_URL ||
		'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
	imageryAttribution:
		import.meta.env.PUBLIC_IMAGERY_ATTRIBUTION ||
		'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
	defaultCenter: [-98.34, 30.55] as [number, number],
	defaultZoom: 5
};
