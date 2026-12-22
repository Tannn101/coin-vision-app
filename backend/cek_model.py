from ultralytics import YOLO

model = YOLO("best.pt")
print("NAMES:", model.names)
