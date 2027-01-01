/* Shared accordion guides for Trim, Crop, Merge and Audio Extractor. */
(()=>{
  "use strict";
  const dialog=document.getElementById("tool-guide-dialog");
  const content=document.getElementById("tool-guide-content");
  const title=document.getElementById("tool-guide-title");
  const description=document.getElementById("tool-guide-description");
  const close=document.getElementById("tool-guide-close");
  if(!dialog||!content||!title||!description||!close)return;
  const guides={
    trim:{
      title:"Video Trimmer · Guide",
      description:"Choose a range, preview it, and export without changing the source file.",
      topics:[
        ["Start and End","Set the exact in/out points with the time fields or the range handles. The selected duration is shown beside them. Values are measured from the beginning of the source."],
        ["Keep selected range","Exports only the portion between Start and End. Everything before and after the selection is excluded."],
        ["Remove selected range","Removes the selected portion and joins the remaining beginning and ending sections. A valid amount of media must remain."],
        ["Preview and frame stepping","Use Previous frame and Next frame to inspect the cut precisely. Preview Selection plays only the selected interval; it does not create an output file."],
        ["Done versus Export","Done saves a temporary edit into Edited Videos so it can be used by other Soleus tools. Export writes a new file to the location you choose. The imported source is never overwritten."],
        ["Equal Split and range tools","The additional range tools can set a range by distance or split a video into equal segments. Equal Split is only available for video sources."]
      ]
    },
    crop:{
      title:"Crop & Rotate · Guide",
      description:"Adjust the visible frame and confirm the result only when it looks right.",
      topics:[
        ["Frame coordinates","Left (X) and Top (Y) set the crop origin. Width and Height set the output frame size. Coordinates are relative to the source frame and use even-pixel alignment where required by the codec."],
        ["Aspect presets","Choose Original, Free, or a ratio such as 16:9 or 1:1. A preset keeps the chosen ratio while you resize; Free lets width and height change independently."],
        ["Snap and symmetric resize","Snap helps align the selection to the center. Symmetric resize changes both sides around the center, horizontally, vertically, or on both axes."],
        ["Outside area","Remove crops the frame. Fill · Black or Fill · White preserves the frame size and fills the area outside the chosen rectangle. Fill positioning controls whether the selected image stays in place or is centered."],
        ["Rotation","Whole-video rotation changes the orientation of the source. Frame rotation turns the selected rectangle. Some rotation and fill operations require video re-encoding; Soleus indicates this before export."],
        ["Done, Apply to and Export","Done saves a temporary edited version to Edited Videos. Apply to… applies compatible settings to selected media. Export creates a separate output file. The original source stays unchanged."]
      ]
    },
    merge:{
      title:"Merge and Fix · Guide",
      description:"Arrange clips, check stream compatibility, then choose the safest output mode.",
      topics:[
        ["Add clips and order","Import videos or add them from Media. Drag clips to reorder them; playback and export follow the left-to-right timeline order."],
        ["Timeline context menu","Right-click a clip for Duplicate, Move left, Move right, or Remove. Duplicate creates another timeline entry; it does not create or modify a source file."],
        ["Compatibility report","The inspector reports differences that can prevent stream-copy merging, such as codec, resolution, frame rate, or stream configuration. Resolve the listed issues before exporting."],
        ["Audio repair","Edit tracks can add silent audio, remove audio, or convert the audio tracks to a common format. These choices affect the merged output, not the imported files."],
        ["Stream copy versus re-encode","Stream copy is preferred because it keeps encoded streams unchanged. Normalization or incompatible settings may require re-encoding; review the inspector's mode and estimate before exporting."],
        ["Export safety","Export writes a new merged file. Existing files are not meant to be overwritten, and the source clips remain available in Media."]
      ]
    },
    audio:{
      title:"Audio Extractor · Guide",
      description:"Select audio tracks from video or audio files and arrange them into one output.",
      topics:[
        ["Import supported media","Add videos or audio-only files to Media. A video can contribute one of its audio tracks; an audio-only file contributes its available audio stream."],
        ["Choose an audio track","Select the timeline clip, then choose the language or track in the inspector. The preview may play the default track, while the export uses the selected track."],
        ["Order and duplicate clips","Drag clips to reorder them, or use Duplicate, Move left, and Move right. The audio output follows the timeline from left to right."],
        ["Original quality · Stream copy","When every selected track has compatible codec parameters, Soleus can copy the audio packets without re-encoding. Some codec combinations require a common output format."],
        ["Conversion settings","Choose a format to convert the selected audio. Sample rate, channel count, bitrate, and bit depth depend on the chosen format. The original media remains unchanged."],
        ["Include silence","This option is for silent video clips in a converted sequence. It preserves their duration as silence. Audio-only files must have a usable audio stream."],
        ["Export","The estimate is based on selected audio-track durations and the chosen format. Export writes a new audio file to the destination you choose."]
      ]
    }
  };
  function openGuide(key){
    const guide=guides[key];if(!guide)return;
    title.textContent=guide.title;description.textContent=guide.description;content.replaceChildren();
    for(const [heading,body] of guide.topics){
      const item=document.createElement("details");item.className="stt-guide-item";
      const summary=document.createElement("summary");summary.textContent=heading;
      const panel=document.createElement("div");panel.className="stt-guide-panel";
      const paragraph=document.createElement("p");paragraph.textContent=body;
      panel.append(paragraph);item.append(summary,panel);
      item.addEventListener("toggle",()=>{if(item.open)for(const sibling of content.querySelectorAll(".stt-guide-item"))if(sibling!==item)sibling.open=false;});
      content.append(item);
    }
    if(!dialog.open)dialog.showModal();
  }
  document.querySelectorAll("[data-guide]").forEach(button=>button.addEventListener("click",()=>openGuide(button.dataset.guide)));
  close.addEventListener("click",()=>dialog.close());
  dialog.addEventListener("click",event=>{if(event.target===dialog)dialog.close();});
})();