from ultralytics import YOLO

model = YOLO("weights.pt")
print("NAMES:", model.names)
