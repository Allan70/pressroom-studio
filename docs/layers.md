## Printshop layer reference

Open the saved project in the studio and pick the product side. The Layers panel lists the top layer first. Select a picture to see its original filename or a text layer to inspect its wording, font and ink. Hidden layers remain in the project and order for editing. Exclude them and layers with zero opacity from production.

Each order item stores its own design under `design.surfaces.front` and, where applicable, `design.surfaces.back`. The `layers` array uses drawing order, bottom first. Use the product, side and array index together to distinguish repeated filenames. Each picture includes its original PNG or JPEG data URL in `image` and the source name in `filename`. Text uses `text`, `textStyle` and `ink`. The optional display name is in `name`.

Each layer now carries its own placement, anchor, mapping and print area. Use the surface values as a fallback for older projects. Placement x and y are millimetres from the anchor, positive right and up. Width and height are millimetres and angle is counterclockwise in degrees. Each layer is mapped separately onto the product, in array order.

Within a layer, fit images proportionally to the frame. The original x and y fields are local percentage offsets, positive right and down. Zoom and opacity are percentages and local rotation is clockwise in degrees. Apply these local adjustments before the layer's placement. Compare with the approved preview before printing.
