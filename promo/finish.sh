#!/bin/bash
# finish.sh <slug> : frames + mix.wav -> work/<slug>/video.mp4 and a contact sheet qa.jpg, then checks the file
set -e; cd "$(dirname "$0")/work/$1"; D=$(python3 -c "import json;print(json.load(open('data.json'))['dur'])")
[ "$(ls frames | wc -l)" = "$(python3 -c "print(round($D*30))")" ] || { echo "nedostaju kadrovi"; exit 1; }
ffmpeg -y -v error -framerate 30 -i frames/%05d.jpg -i mix.wav -c:v libx264 -preset fast -crf 17 -pix_fmt yuv420p -color_range tv -c:a aac -b:a 192k -t "$D" -movflags +faststart video.mp4
ffmpeg -y -v error -i video.mp4 -vf "fps=2,scale=190:338,tile=10x4" -frames:v 1 qa.jpg
ffprobe -v error -show_entries format=duration,size -of csv=p=0 video.mp4; ffprobe -v error -select_streams v -show_entries stream=width,height,nb_frames -of csv=p=0 video.mp4
ffmpeg -hide_banner -i video.mp4 -af ebur128 -f null - 2>&1 | grep -E "^ +I:" | tail -1
