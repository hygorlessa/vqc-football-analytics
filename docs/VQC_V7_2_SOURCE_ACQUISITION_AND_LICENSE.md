# VQC v7.2 — External Source Acquisition & Rights Guide

This guide describes how the VQC curriculum can use each selected source without bundling third-party raw media in production.

## NFL Big Data Bowl 2025
Official data page: https://www.kaggle.com/competitions/nfl-big-data-bowl-2025/data

Access: accept the Kaggle/NFL competition rules. The dataset contains `games.csv`, `plays.csv`, `players.csv`, `player_play.csv`, and weekly tracking CSV files. Tracking comes from NFL Next Gen Stats; `pff_` fields are provided by Pro Football Focus.

VQC high-value signals include `receiverAlignment`, `offenseFormation`, `pff_runConceptPrimary`, `pff_runConceptSecondary`, `pff_runPassOption`, `pff_passCoverage`, `pff_manZone`, `playAction`, `dropbackType`, run location, situation, player-play blocking/coverage/rusher fields, and frame-level x/y/kinematics/event data.

Policy: authorized local copy only. Do not redistribute raw competition data in the VQC source release.

## Football Player Tracking Dataset
Repository: https://github.com/trevorfiez/Football-Player-Tracking-Dataset

The public repository includes annotation directories (`player_annotations`, `background_annotations`, `player_tracks`, `oregon_state_players`) but not the raw images. Its README documents historic coaches-view NFL games used in the annotation work and old retrieval instructions; those historic download mechanisms are not a production dependency for VQC.

VQC use: player/background discrimination, player census, track continuity, occlusion recovery, coaches-view robustness. Do not treat it as a tactical-label dataset.

## MUVY
Data article: https://www.sciencedirect.com/science/article/pii/S2352340926005536
Zenodo record: https://zenodo.org/records/13883315

The 2026 data article describes 141 recordings, 31 events, seven sports (including American football), about 3h15m total footage, video metadata, viewpoint labels and frame-level object annotations. The Zenodo v1 archive is approximately 7.8 GB and documents camera IDs, YouTube URLs, extracted frames and object annotations, with real-world shake, blur, occlusion and abrupt motion.

VQC use: viewpoint quality, occlusion/blur robustness, referee/player/ball separation, multi-view consistency. It is not tactical ground truth.

Policy: keep raw media out of VQC releases and verify the dataset record's applicable Creative Commons/usage terms before any redistribution.

## VideoNet
Repository: https://github.com/RAIVNLab/VideoNet
Dataset: https://huggingface.co/datasets/raivn/VideoNet

VideoNet contains 1,000 actions across 37 domains. The public benchmark supports 4,000 MCQ test items, 1,000 MCQ validation items and 4,000 binary test items, with 0/1/2/3-shot in-context variants. The Hugging Face training structure includes `transcript.parquet`, `transcript_title.parquet`, `single_action.parquet`, and `val.parquet`; each training clip yields positive binary, negative binary and MCQ VQA pairs. The dataset card exposes American-football examples such as `targeting`, `sweep`, `draw`, `TFL`, and `illegal batting`.

Important: the training `action` labels may be noisy, and source clips originate from YouTube. Visual evidence must outrank transcript/title semantics.

Policy: gated; benchmark clips are for research/educational use under the dataset access terms and copyright law. Do not redistribute media.

## SportR
Repository: https://github.com/chili-lab/SportR
Dataset: https://huggingface.co/datasets/haotianxia/SportR

SportR covers basketball, soccer, American football, badminton and table tennis. Public documentation reports 4,789 images, 2,052 videos, 20,000+ QA pairs and 6,841 human-authored reasoning annotations, with visual grounding/bounding boxes for images and tactic/rule reasoning tasks.

VQC use: evidence localization, perception-before-classification discipline, rule/tactic reasoning evaluation and adversarial QC. VQC stores concise evidence/provenance, not private model chain-of-thought.

Policy: annotations are CC BY-NC 4.0; media is gated for non-commercial research and remains copyrighted by original footage owners. Do not ship SportR media in production.

## Sports-1M
Paper/project: https://cs.stanford.edu/~karpathy/deepvideo/
Paper: https://cs.stanford.edu/groups/vision/pdf/karpathy14.pdf

Sports-1M introduced roughly 1–1.1 million YouTube videos over 487 sports classes for large-scale video representation learning.

VQC use: broad sports-domain prior only. It is explicitly prohibited as tactical supervision for formation, front, coverage, run concept, protection or assignment.

## Production rule
No third-party raw media is included in the VQC source package. Gated or non-commercial datasets remain offline research/regression assets unless separate licensing explicitly permits broader use.
