import React, { useState, useRef, useCallback, useEffect, useEffectEvent, useMemo } from 'react';
import {
  UploadCloud,
  Image as ImageIcon,
  Trash2,
  GripVertical,
  Printer,
  Info,
  Loader2,
  Plus,
  AlertTriangle,
  Link as LinkIcon,
  Crop as CropIcon,
  X,
  Check,
  ZoomIn,
  Download,
} from 'lucide-react';
import { useError } from '../contexts/useError';
import { useLocalStorage } from '../hooks/useLocalStorage';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import Cropper, { type Area, type MediaSize } from 'react-easy-crop';
import { PAPER_SIZES, type PaperSize } from '../lib/paper';
import {
  BUTTON_PRESETS,
  artDiameterInches,
  computeSheetLayout,
  generateButtonSheet,
  suggestCutSize,
  type ArtworkFit,
  type WrapFill,
} from '../lib/buttons';
import { buildTemplatePng, buildTemplateSvg, templateSizePx, TEMPLATE_DPI } from '../lib/buttonTemplate';
import { downloadBlob, pdfBlob } from '../lib/download';
import '../App.css';

interface ImageFile {
  id: string;
  file: globalThis.File;
  previewUrl: string;
  isLowQuality: boolean;
  copies: number;
  fit: ArtworkFit;
}

const MAX_COPIES = 500;
const LOW_QUALITY_PX = 400;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;
const MAX_CROP_PX = 4000;

function clampCopies(value: string): number {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_COPIES, Math.max(1, n));
}

interface SortableImageItemProps {
  item: ImageFile;
  onRemove: (id: string) => void;
  onCrop: (id: string) => void;
  onChange: (id: string, changes: Partial<Pick<ImageFile, 'copies' | 'fit'>>) => void;
}

function SortableImageItem({ item, onRemove, onCrop, onChange }: SortableImageItemProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id: item.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div ref={setNodeRef} style={style} className="file-item button-item">
      <div className="button-item-row">
        <div className="file-info">
          <div {...attributes} {...listeners} className="drag-handle">
            <GripVertical size={18} />
          </div>
          <img src={item.previewUrl} alt="" className="button-item-thumb" />
          <span className="file-name" title={item.file.name}>{item.file.name}</span>
          {item.isLowQuality && (
             <span title="Low resolution. Print may look pixelated." className="low-quality-icon">
               <AlertTriangle size={16} />
             </span>
          )}
        </div>
        <div className="item-actions">
          <button
            className="crop-btn"
            onClick={() => onCrop(item.id)}
            aria-label="Crop image"
            title="Crop"
          >
            <CropIcon size={18} />
          </button>
          <button
            className="remove-btn"
            onClick={() => onRemove(item.id)}
            aria-label="Remove image"
            title="Remove"
          >
            <Trash2 size={18} />
          </button>
        </div>
      </div>
      <div className="button-item-controls">
        <div className="segmented" role="group" aria-label="Artwork sizing">
          <button
            type="button"
            className={item.fit === 'cut' ? 'active' : ''}
            onClick={() => onChange(item.id, { fit: 'cut' })}
            title="Art fills the whole cut circle and wraps around the edge"
          >
            Full bleed
          </button>
          <button
            type="button"
            className={item.fit === 'face' ? 'active' : ''}
            onClick={() => onChange(item.id, { fit: 'face' })}
            title="Art fits the visible front; the edge uses the wrap fill"
          >
            Front face
          </button>
        </div>
        <label className="copies-control">
          Copies
          <input
            type="number"
            min={1}
            max={MAX_COPIES}
            value={item.copies}
            onChange={(e) => onChange(item.id, { copies: clampCopies(e.target.value) })}
          />
        </label>
      </div>
    </div>
  );
}

export default function ButtonPrinter() {
  useEffect(() => {
    document.title = "Button Printer - Nick's Pride Print Shop";
  }, []);

  const { showError } = useError();
  const [images, setImages] = useState<ImageFile[]>([]);

  // Size
  const [buttonSize, setButtonSize] = useLocalStorage<number>('prideprint_button_size', 1.25);
  const [isCustomSize, setIsCustomSize] = useLocalStorage<boolean>('prideprint_is_custom_size', false);
  const [cutSize, setCutSize] = useLocalStorage<number>('prideprint_button_cut_size', suggestCutSize(buttonSize));
  const effectiveCutSize = Math.max(cutSize, buttonSize);

  // Artwork
  const [defaultFit, setDefaultFit] = useLocalStorage<ArtworkFit>('prideprint_button_artwork_fit', 'cut');
  const [defaultCopies, setDefaultCopies] = useLocalStorage<number>('prideprint_button_copies', 1);
  const [wrapFill, setWrapFill] = useLocalStorage<WrapFill>('prideprint_button_wrap_fill', 'white');
  const [wrapColor, setWrapColor] = useLocalStorage<string>('prideprint_button_wrap_color', '#ffffff');
  const [printBleed, setPrintBleed] = useLocalStorage<boolean>('prideprint_button_bleed', true);

  // Sheet
  const [paperSize, setPaperSize] = useLocalStorage<PaperSize>('prideprint_paper_size', 'Letter');
  const [tightPacking, setTightPacking] = useLocalStorage<boolean>('prideprint_button_tight_packing', false);
  const [showOutline, setShowOutline] = useLocalStorage<boolean>('prideprint_button_outline', true);
  const [showFaceGuide, setShowFaceGuide] = useLocalStorage<boolean>('prideprint_button_face_guide', true);
  const [scaleCheck, setScaleCheck] = useLocalStorage<boolean>('prideprint_button_scale_check', true);

  const [imgUrl, setImgUrl] = useState('');
  const [isUrlLoading, setIsUrlLoading] = useState(false);

  // Crop states
  const [croppingImageId, setCroppingImageId] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [cropMediaSize, setCropMediaSize] = useState<MediaSize | null>(null);

  const [isGeneratingDownload, setIsGeneratingDownload] = useState(false);
  const [isPreviewGenerating, setIsPreviewGenerating] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  // ----- Derived values -----

  const artDiameterPts = artDiameterInches(effectiveCutSize, printBleed) * 72;
  const layout = useMemo(
    () => computeSheetLayout(paperSize, artDiameterPts, tightPacking),
    [paperSize, artDiameterPts, tightPacking],
  );
  const perSheet = layout.centers.length;
  const totalButtons = images.reduce((sum, img) => sum + img.copies, 0);
  const sheetCount = Math.ceil(totalButtons / perSheet);

  const mixedFit = images.some(img => img.fit !== images[0].fit);
  const shownFit = images.length > 0 && !mixedFit ? images[0].fit : defaultFit;
  const mixedCopies = images.some(img => img.copies !== images[0].copies);
  const anyFaceFit = images.length > 0 ? images.some(img => img.fit === 'face') : defaultFit === 'face';

  const croppingImage = images.find(i => i.id === croppingImageId);
  // Zoom at which the whole picture fits inside the square
  const fitZoom = cropMediaSize
    ? Math.min(cropMediaSize.naturalWidth, cropMediaSize.naturalHeight) /
      Math.max(cropMediaSize.naturalWidth, cropMediaSize.naturalHeight)
    : 1;

  // ----- Image list -----

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setImages((items) => {
        const oldIndex = items.findIndex(i => i.id === active.id);
        const newIndex = items.findIndex(i => i.id === over.id);
        return arrayMove(items, oldIndex, newIndex);
      });
    }
  };

  const handleFilesAdded = async (newFiles: globalThis.File[]) => {
    const validImages = newFiles.filter(f => f.type.startsWith('image/'));
    if (validImages.length === 0) return;

    for (const file of validImages) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.src = url;
      try {
        await img.decode();
      } catch {
        URL.revokeObjectURL(url);
        showError(`"${file.name}" couldn't be opened. Try saving it as a JPG or PNG.`);
        continue;
      }

      setImages(prev => [...prev, {
        id: `${file.name}-${Date.now()}-${Math.random()}`,
        file,
        previewUrl: url,
        isLowQuality: Math.min(img.naturalWidth, img.naturalHeight) < LOW_QUALITY_PX,
        copies: defaultCopies,
        fit: defaultFit,
      }]);
    }
  };

  const addImageFromUrl = async (url: string) => {
    setIsUrlLoading(true);
    try {
       const proxyUrl = import.meta.env.DEV
         ? `https://corsproxy.io/?${encodeURIComponent(url)}`
         : `/api/proxy?url=${encodeURIComponent(url)}`;
       const res = await fetch(proxyUrl);
       if (!res.ok) throw new Error("Failed to fetch");
       const blob = await res.blob();
       if (!blob.type.startsWith('image/')) throw new Error("Not an image");

       const name = decodeURIComponent(new URL(url).pathname.split('/').pop() || '') || 'url-image';
       const file = new File([blob], name, { type: blob.type });
       await handleFilesAdded([file]);
       return true;
    } catch {
       showError("Could not load image from that URL. It might be protected or invalid.");
       return false;
    } finally {
       setIsUrlLoading(false);
    }
  };

  const handleAddUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imgUrl) return;
    if (await addImageFromUrl(imgUrl)) setImgUrl('');
  };

  // Ctrl+V anywhere on the page adds a copied image (or image link)
  const onPaste = useEffectEvent((e: ClipboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable="true"]')) return;

    const files = Array.from(e.clipboardData?.files ?? []).filter(f => f.type.startsWith('image/'));
    if (files.length > 0) {
      e.preventDefault();
      handleFilesAdded(files);
      return;
    }
    const text = e.clipboardData?.getData('text/plain').trim() ?? '';
    if (/^https?:\/\/\S+$/i.test(text)) {
      e.preventDefault();
      addImageFromUrl(text);
    }
  });

  useEffect(() => {
    const listener = (e: ClipboardEvent) => onPaste(e);
    window.addEventListener('paste', listener);
    return () => window.removeEventListener('paste', listener);
  }, []);

  const updateImage = useCallback((id: string, changes: Partial<Pick<ImageFile, 'copies' | 'fit'>>) => {
    setImages(prev => prev.map(img => (img.id === id ? { ...img, ...changes } : img)));
  }, []);

  const applyFitToAll = (fit: ArtworkFit) => {
    setDefaultFit(fit);
    setImages(prev => prev.map(img => ({ ...img, fit })));
  };

  const applyCopiesToAll = (copies: number) => {
    setDefaultCopies(copies);
    setImages(prev => prev.map(img => ({ ...img, copies })));
  };

  const removeFile = (id: string) => {
    setImages(prev => {
      const item = prev.find(i => i.id === id);
      if (item) URL.revokeObjectURL(item.previewUrl);
      return prev.filter(f => f.id !== id);
    });
  };

  // ----- Cropping -----

  const handleSaveCrop = async () => {
    if (!croppingImage || !croppedAreaPixels) return;

    try {
       const img = new Image();
       img.src = croppingImage.previewUrl;
       await img.decode();

       // The square may reach past the picture when zoomed out, so draw the
       // picture offset onto a square canvas. Empty space stays transparent.
       const scale = Math.min(1, MAX_CROP_PX / croppedAreaPixels.width);
       const size = Math.max(1, Math.round(croppedAreaPixels.width * scale));
       const canvas = document.createElement('canvas');
       canvas.width = size;
       canvas.height = size;
       const ctx = canvas.getContext('2d');
       if (!ctx) throw new Error("No canvas");
       ctx.imageSmoothingQuality = 'high';
       ctx.scale(scale, scale);
       ctx.drawImage(img, -croppedAreaPixels.x, -croppedAreaPixels.y);

       // PNG keeps transparency (e.g. a circle design's corners)
       const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
       if (!blob) throw new Error("Failed to create blob");

       const baseName = croppingImage.file.name.replace(/\.[^.]+$/, '');
       const newFile = new File([blob], `${baseName}.png`, { type: 'image/png' });
       const newPreviewUrl = URL.createObjectURL(blob);
       const croppedId = croppingImage.id;

       setImages(prev => prev.map(imgItem => {
         if (imgItem.id === croppedId) {
           return {
             ...imgItem,
             file: newFile,
             previewUrl: newPreviewUrl,
             isLowQuality: size < LOW_QUALITY_PX,
           };
         }
         return imgItem;
       }));
       URL.revokeObjectURL(croppingImage.previewUrl);

       closeCropModal();
    } catch (e) {
       console.error(e);
       showError("Failed to crop image.");
    }
  };

  const closeCropModal = () => {
    setCroppingImageId(null);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
    setCropMediaSize(null);
  };

  // ----- File drop -----

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragActive(true);
  };

  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragActive(false);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesAdded(Array.from(e.dataTransfer.files));
    }
  };

  // ----- PDF -----

  const generatePdfBytes = useCallback((forPreview: boolean) => {
    return generateButtonSheet(
      images.map(img => ({ file: img.file, copies: img.copies, fit: img.fit })),
      {
        paperSize,
        faceSize: buttonSize,
        cutSize: effectiveCutSize,
        bleed: printBleed,
        wrapFill,
        wrapColor,
        tightPacking,
        cutLine: showOutline,
        scaleCheck,
        faceGuide: forPreview && showFaceGuide,
      },
    );
  }, [images, paperSize, buttonSize, effectiveCutSize, printBleed, wrapFill, wrapColor, tightPacking, showOutline, scaleCheck, showFaceGuide]);

  useEffect(() => {
    let isMounted = true;
    let urlToRevoke: string | null = null;

    const updatePreview = async () => {
      if (images.length === 0) {
        setPreviewPdfUrl(null);
        setIsPreviewGenerating(false);
        return;
      }

      setIsPreviewGenerating(true);
      try {
        const bytes = await generatePdfBytes(true);
        if (!isMounted || !bytes) return;

        const url = URL.createObjectURL(pdfBlob(bytes));
        setPreviewPdfUrl(url);
        urlToRevoke = url;
      } catch (err) {
        console.error("Error generating preview:", err);
      } finally {
        if (isMounted) setIsPreviewGenerating(false);
      }
    };

    const timeoutId = setTimeout(updatePreview, 600);

    return () => {
      isMounted = false;
      clearTimeout(timeoutId);
      if (urlToRevoke) {
        URL.revokeObjectURL(urlToRevoke);
      }
    };
  }, [generatePdfBytes, images.length]);

  const downloadPDF = async () => {
    if (images.length === 0) return;
    setIsGeneratingDownload(true);

    try {
      const pdfBytes = await generatePdfBytes(false);
      if (!pdfBytes) return;
      downloadBlob(pdfBlob(pdfBytes), `buttons_${buttonSize}in_${Date.now()}.pdf`);
    } catch (error) {
      console.error('Error generating PDF:', error);
      showError('An error occurred while generating the PDF. Please try again.');
    } finally {
      setIsGeneratingDownload(false);
    }
  };

  const downloadTemplate = async (format: 'svg' | 'png') => {
    const name = `button-template_${buttonSize}in_cut-${effectiveCutSize}in.${format}`;
    try {
      const blob = format === 'svg'
        ? new Blob([buildTemplateSvg(buttonSize, effectiveCutSize)], { type: 'image/svg+xml' })
        : await buildTemplatePng(buttonSize, effectiveCutSize);
      downloadBlob(blob, name);
    } catch (error) {
      console.error('Error generating template:', error);
      showError('Could not create the design template. Please try again.');
    }
  };

  const setSize = (size: number) => {
    setButtonSize(size);
    setCutSize(suggestCutSize(size));
  };

  const templatePx = templateSizePx(effectiveCutSize);

  return (
    <div className="app-container">
      {croppingImage && (
        <div className="crop-modal-overlay">
          <div className="crop-modal-content glass-panel">
            <div className="crop-modal-header">
              <h3>Adjust Image</h3>
              <button onClick={closeCropModal} className="close-modal-btn" aria-label="Close">
                <X size={20} />
              </button>
            </div>
            <div className="crop-container">
               <Cropper
                  image={croppingImage.previewUrl}
                  crop={crop}
                  zoom={zoom}
                  minZoom={MIN_ZOOM}
                  maxZoom={MAX_ZOOM}
                  zoomSpeed={0.1}
                  restrictPosition={false}
                  aspect={1}
                  cropShape="rect"
                  showGrid={false}
                  classes={{ cropAreaClassName: `button-crop-area${croppingImage.fit === 'cut' ? ' show-cut' : ''}` }}
                  style={{
                    // The square is the cut circle's square for full-bleed art
                    // (bleed is added outside it), or the front face for
                    // front-face art. Bleed never changes the framing.
                    cropAreaStyle: {
                      '--face-ratio': croppingImage.fit === 'cut' ? buttonSize / effectiveCutSize : 1,
                      '--cut-ratio': 1,
                    } as React.CSSProperties,
                  }}
                  onCropChange={setCrop}
                  onZoomChange={setZoom}
                  onMediaLoaded={setCropMediaSize}
                  onCropComplete={(_croppedArea, areaPixels) => {
                     setCroppedAreaPixels(areaPixels);
                  }}
               />
            </div>
            <p className="crop-hint">
              {croppingImage.fit === 'cut'
                ? 'The circle touching the square is the cut line, and only what is inside the dashed pink circle shows on the front. Print bleed adds a border outside this without moving your picture.'
                : 'The square is exactly what gets printed, at the size of the front face. The dashed pink circle is the visible front.'}
              {' '}Drag to move, scroll or use the slider to zoom. Zoom out to fit the whole picture.
            </p>
            <div className="crop-controls">
              <ZoomIn size={18} className="zoom-icon" />
              <input
                type="range"
                value={zoom}
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.01}
                aria-label="Zoom"
                onChange={(e) => setZoom(Number(e.target.value))}
                className="zoom-slider"
              />
              <label className="zoom-percent">
                <input
                  type="number"
                  min={Math.round(MIN_ZOOM * 100)}
                  max={Math.round(MAX_ZOOM * 100)}
                  step={1}
                  value={Math.round(zoom * 100)}
                  onChange={(e) => {
                    const pct = Number(e.target.value);
                    if (pct > 0) setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, pct / 100)));
                  }}
                  aria-label="Zoom percent"
                />
                %
              </label>
            </div>
            <div className="crop-presets">
              <button type="button" className="secondary-btn" onClick={() => { setZoom(fitZoom); setCrop({ x: 0, y: 0 }); }}>
                Fit whole picture
              </button>
              {croppingImage.fit === 'cut' && (
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    setZoom(Math.max(MIN_ZOOM, fitZoom * buttonSize / effectiveCutSize));
                    setCrop({ x: 0, y: 0 });
                  }}
                >
                  Fit inside front
                </button>
              )}
              <button type="button" className="secondary-btn" onClick={() => { setZoom(1); setCrop({ x: 0, y: 0 }); }}>
                Fill square
              </button>
            </div>
            <div className="crop-modal-footer">
              <button className="save-crop-btn" onClick={handleSaveCrop}>
                 <Check size={18} /> Save Crop
              </button>
            </div>
          </div>
        </div>
      )}

      <header className="header">
        <h1>Button Printer</h1>
        <p>Upload images or paste URLs to perfectly arrange them on a print-ready sheet</p>
      </header>

      <main className="main-content">
        <div className="left-column">
          <div className="instructions-banner glass-panel">
            <Info size={24} className="info-icon" />
            <div className="instructions-text">
              <strong>How to use</strong>
              <p>Upload, drop or <strong>paste (Ctrl+V)</strong> your button artwork. Each button gets a cut line at the full cut size, including the part that wraps behind the button. The dashed pink circle in the preview shows what will be visible on the front. Designing new art? Grab the <strong>design template</strong> in Step 2.</p>
            </div>
          </div>

          <div className="preview-container glass-panel">
            <h2 className="panel-title">Live Preview</h2>
            <div className="preview-frame-wrapper">
              {images.length === 0 && !isPreviewGenerating && (
                <div className="preview-empty">
                  <ImageIcon size={48} className="preview-empty-icon" />
                  <p>Upload images to see preview</p>
                </div>
              )}

              {previewPdfUrl && (
                <iframe
                  src={`${previewPdfUrl}#view=FitH&toolbar=0&navpanes=0`}
                  className={`pdf-preview ${isPreviewGenerating ? 'faded' : ''}`}
                  title="PDF Preview"
                />
              )}

              {isPreviewGenerating && (
                <div className="preview-loading-overlay">
                  <Loader2 className="spinning-icon" size={48} />
                  <p>Crunching pixels...</p>
                </div>
              )}
            </div>
          </div>
        </div>

        <aside className="sidebar">
          {/* Step 1: Upload Images */}
          <div
            className={`panel-section glass-panel step-panel ${isDragActive ? 'drag-active' : ''}`}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
          >
            <div className="step-header">
              <span className="step-number">1</span>
              <h2 className="panel-title">Upload Artwork</h2>
            </div>

            <form onSubmit={handleAddUrl} className="url-upload-form">
              <div className="url-input-wrapper">
                <LinkIcon size={16} className="url-icon" />
                <input
                  type="url"
                  className="url-input"
                  placeholder="Paste an image URL here..."
                  value={imgUrl}
                  onChange={(e) => setImgUrl(e.target.value)}
                  disabled={isUrlLoading}
                />
              </div>
              <button type="submit" className="url-submit-btn" disabled={isUrlLoading || !imgUrl}>
                {isUrlLoading ? <Loader2 size={16} className="spinning-icon" /> : 'Add'}
              </button>
            </form>

            <div className="upload-divider">
              <span>OR</span>
            </div>

            {images.length === 0 ? (
              <div
                className="upload-placeholder"
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadCloud className="upload-icon" />
                <p>Click, drag or paste images here (JPG/PNG)</p>
              </div>
            ) : (
              <div className="file-manager">
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleDragEnd}
                >
                  <div className="file-list">
                    <SortableContext
                      items={images.map(f => f.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      {images.map(img => (
                        <SortableImageItem
                          key={img.id}
                          item={img}
                          onRemove={removeFile}
                          onCrop={setCroppingImageId}
                          onChange={updateImage}
                        />
                      ))}
                    </SortableContext>
                  </div>
                </DndContext>
                <button
                  className="add-more-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Plus size={18} /> Add more Images
                </button>
              </div>
            )}
            <input
              type="file"
              ref={fileInputRef}
              className="file-input"
              multiple
              accept="image/*"
              onChange={(e) => {
                if (e.target.files) handleFilesAdded(Array.from(e.target.files));
                e.target.value = '';
              }}
            />
          </div>

          {/* Step 2: Button Size */}
          <div className="panel-section glass-panel step-panel">
            <div className="step-header">
              <span className="step-number">2</span>
              <h2 className="panel-title">Button Size</h2>
            </div>

            <div className="settings-group">
              <label className="settings-label">
                <strong>Button Size (Inches)</strong>
                <select
                  className="settings-input"
                  value={isCustomSize ? "custom" : buttonSize.toString()}
                  onChange={(e) => {
                    if (e.target.value === "custom") {
                      setIsCustomSize(true);
                    } else {
                      setIsCustomSize(false);
                      setSize(Number(e.target.value));
                    }
                  }}
                >
                  {BUTTON_PRESETS.map(size => (
                    <option key={size} value={size.toString()}>
                      {size}"{size === 1.25 ? ' (Most Common)' : ''}
                    </option>
                  ))}
                  <option value="custom">Custom Size...</option>
                </select>

                {isCustomSize && (
                  <input
                    type="number"
                    className="settings-input"
                    value={buttonSize}
                    onChange={(e) => setSize(Number(e.target.value) || 1)}
                    step="0.25"
                    min="0.5"
                    placeholder="Enter custom size"
                  />
                )}
                <span className="settings-hint">The size of the front face of the finished button.</span>
              </label>

              <label className="settings-label">
                <strong>Cut Diameter (Inches)</strong>
                <input
                  type="number"
                  className="settings-input"
                  value={cutSize}
                  onChange={(e) => {
                    const size = parseFloat(e.target.value);
                    if (size > 0) setCutSize(size);
                  }}
                  step="0.001"
                  min={buttonSize}
                />
                {cutSize <= buttonSize ? (
                  <span className="settings-hint warning">The cut diameter has to be larger than the button size, so there is paper to wrap around the edge.</span>
                ) : (
                  <span className="settings-hint">Includes the extra {((cutSize - buttonSize) / 2).toFixed(3)}" that wraps behind the button. Check your machine's cutter or template, because this varies a little by brand.</span>
                )}
              </label>

              <div className="template-box">
                <strong>Design Template</strong>
                <p>
                  Send this to whoever is designing. It marks the cut line, the visible front and a safe zone for text,
                  at {templatePx} × {templatePx} px ({TEMPLATE_DPI} DPI). Hide the template layer before exporting.
                </p>
                <div className="template-buttons">
                  <button type="button" className="secondary-btn" onClick={() => downloadTemplate('png')}>
                    <Download size={16} /> PNG
                  </button>
                  <button type="button" className="secondary-btn" onClick={() => downloadTemplate('svg')}>
                    <Download size={16} /> SVG
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Step 3: Artwork */}
          <div className="panel-section glass-panel step-panel">
            <div className="step-header">
              <span className="step-number">3</span>
              <h2 className="panel-title">Artwork</h2>
            </div>

            <div className="settings-group">
              <label className="settings-label">
                <strong>Artwork Sizing{images.length > 0 ? ' (all images)' : ''}</strong>
                <select
                  className="settings-input"
                  value={mixedFit ? 'mixed' : shownFit}
                  onChange={(e) => applyFitToAll(e.target.value as ArtworkFit)}
                >
                  {mixedFit && <option value="mixed" disabled>Mixed (set per image)</option>}
                  <option value="cut">Full bleed (art wraps the edge)</option>
                  <option value="face">Front face (art shows completely)</option>
                </select>
                <span className="settings-hint">
                  Use <em>Full bleed</em> for art that runs off the edge, keeping text inside the dashed guide.
                  Use <em>Front face</em> for art made at the button's front size, like a circle that should show completely.
                  You can also change this for each image in Step 1.
                </span>
              </label>

              {anyFaceFit && (
                <label className="settings-label">
                  <strong>Wrap-Around Edge (Front face art)</strong>
                  <select
                    className="settings-input"
                    value={wrapFill}
                    onChange={(e) => setWrapFill(e.target.value as WrapFill)}
                  >
                    <option value="white">White</option>
                    <option value="color">Solid colour</option>
                    <option value="extend">Extend the artwork's edge</option>
                  </select>
                  {wrapFill === 'color' && (
                    <div className="color-row">
                      <input
                        type="color"
                        value={wrapColor}
                        onChange={(e) => setWrapColor(e.target.value)}
                        aria-label="Wrap-around colour"
                      />
                      <span className="settings-hint">{wrapColor.toUpperCase()}</span>
                    </div>
                  )}
                  <span className="settings-hint">
                    {wrapFill === 'extend'
                      ? 'Stretches the colours at the edge of the design outwards, so a border colour continues around the side.'
                      : 'Fills the part that wraps behind the button.'}
                  </span>
                </label>
              )}

              <label className="settings-label">
                <strong>Copies{images.length > 0 ? ' (all images)' : ' per Image'}</strong>
                <input
                  type="number"
                  className="settings-input"
                  value={defaultCopies}
                  onChange={(e) => applyCopiesToAll(clampCopies(e.target.value))}
                  min={1}
                  max={MAX_COPIES}
                />
                {mixedCopies && (
                  <span className="settings-hint">Images have different copy counts. Changing this sets them all.</span>
                )}
              </label>

              <label className="fix-toggle">
                <input
                  type="checkbox"
                  checked={printBleed}
                  onChange={(e) => setPrintBleed(e.target.checked)}
                />
                <div className="fix-info">
                  <strong>Add Print Bleed</strong>
                  <p>Adds a 1/8" border past the cut line by stretching the picture's edge, so a slightly off cut doesn't leave a white edge. Your crop stays the same.</p>
                </div>
              </label>
            </div>
          </div>

          {/* Step 4: Sheet */}
          <div className="panel-section glass-panel step-panel">
            <div className="step-header">
              <span className="step-number">4</span>
              <h2 className="panel-title">Sheet</h2>
            </div>

            <div className="settings-group">
              <label className="settings-label">
                <strong>Paper Size</strong>
                <select
                  className="settings-input"
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value as PaperSize)}
                >
                  {Object.entries(PAPER_SIZES).map(([key, data]) => (
                    <option key={key} value={key}>{data.name}</option>
                  ))}
                </select>
              </label>

              <label className="fix-toggle">
                <input
                  type="checkbox"
                  checked={tightPacking}
                  onChange={(e) => setTightPacking(e.target.checked)}
                />
                <div className="fix-info">
                  <strong>Tight Packing</strong>
                  <p>
                    Staggers the rows like a honeycomb to fit more buttons per sheet. Pictures are trimmed to their circles so neighbours don't overlap.
                    {tightPacking && !layout.staggered && ' It doesn\'t fit more at this size, so a normal grid is used.'}
                  </p>
                </div>
              </label>

              <label className="fix-toggle">
                <input
                  type="checkbox"
                  checked={showOutline}
                  onChange={(e) => setShowOutline(e.target.checked)}
                />
                <div className="fix-info">
                  <strong>Print Cut Line</strong>
                  <p>Draws a black and white circle at the cut diameter to show exactly where to cut or punch.</p>
                </div>
              </label>

              <label className="fix-toggle">
                <input
                  type="checkbox"
                  checked={scaleCheck}
                  onChange={(e) => setScaleCheck(e.target.checked)}
                />
                <div className="fix-info">
                  <strong>Print Scale Check</strong>
                  <p>Adds a small 1-inch ruler at the bottom of each sheet. Measure it to make sure the printer didn't shrink the page.</p>
                </div>
              </label>

              <label className="fix-toggle">
                <input
                  type="checkbox"
                  checked={showFaceGuide}
                  onChange={(e) => setShowFaceGuide(e.target.checked)}
                />
                <div className="fix-info">
                  <strong>Show Front-Face Guide</strong>
                  <p>Draws a dashed pink circle in the live preview showing what will be visible on the front. It is never printed.</p>
                </div>
              </label>
            </div>
          </div>

          <div className="print-summary glass-panel">
            <div className="summary-stats">
              <div><strong>{perSheet}</strong><span>per sheet</span></div>
              <div><strong>{totalButtons}</strong><span>buttons</span></div>
              <div><strong>{sheetCount}</strong><span>{sheetCount === 1 ? 'sheet' : 'sheets'}</span></div>
            </div>
            <p className="summary-note">
              <AlertTriangle size={14} />
              <span>Print at <strong>100% / Actual size</strong>. "Fit to page" shrinks the buttons so they won't fit the shells.</span>
            </p>
          </div>

          <button
            className="generate-btn"
            onClick={downloadPDF}
            disabled={images.length === 0 || isGeneratingDownload || isPreviewGenerating}
          >
            <Printer size={20} />
            {isGeneratingDownload ? 'Generating...' : 'Download Final PDF'}
          </button>
        </aside>
      </main>
    </div>
  );
}
