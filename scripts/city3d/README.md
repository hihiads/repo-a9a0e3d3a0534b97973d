# 3D city tiles

Builds `backend/city3d/*.bin` (roofs and trees per z15 tile) for the 3D map. Only needed when the sources change.

```
pip install pyogrio pyproj shapely mapbox_earcut numpy scipy pillow rasterio requests
cd <empty working folder>
python download.py && python roofs.py && python trees.py && python pack.py
cp tiles/*.bin <repo>/backend/city3d/
```

Sources, both named on the map:
- ZG3D 2022 3D model, Grad Zagreb, Otvorena dozvola: https://data.zagreb.hr/dataset/zg3d-2022-3d-model-gz
- Canopy height map v2, Meta and World Resources Institute, CC BY 4.0: https://registry.opendata.aws/dataforgood-fb-forestsv2/
