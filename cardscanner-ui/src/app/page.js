"use client";

import { useState, useRef, useEffect } from "react";
import dynamic from "next/dynamic";

const Cropper = dynamic(() => import("react-cropper"), { ssr: false });

export default function CardScannerApp() {
  const [inputMode, setInputMode] = useState("idle"); 
  const [rawImage, setRawImage] = useState(null); 
  const [uploadedImage, setUploadedImage] = useState(null); 
  const [cameraActive, setCameraActive] = useState(false);
  const [statusMsg, setStatusMsg] = useState("Ready to scan");
  const [statusColor, setStatusColor] = useState("var(--accent-green)");
  const [showResults, setShowResults] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  
  const [formData, setFormData] = useState({ 
    name: "", title: "", company: "", phones: [""], emails: [""] 
  });

  const [showInstallOverlay, setShowInstallOverlay] = useState(false);
  const [showIosTooltip, setShowIosTooltip] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateStatus, setUpdateStatus] = useState(""); 
  const deferredPromptRef = useRef(null);
  const waitingWorkerRef = useRef(null);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const resultsRef = useRef(null);
  const fileInputRef = useRef(null);
  const cropperRef = useRef(null);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").then((registration) => {
        if (registration.waiting) {
          waitingWorkerRef.current = registration.waiting;
          setUpdateAvailable(true);
        }
        registration.addEventListener("updatefound", () => {
          const newWorker = registration.installing;
          newWorker.addEventListener("statechange", () => {
            if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
              waitingWorkerRef.current = newWorker;
              setUpdateAvailable(true);
            }
          });
        });
      }).catch(console.error);

      let refreshing = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!refreshing) {
          window.location.reload();
          refreshing = true;
        }
      });
    }

    const handleChunkError = (e) => {
      const msg = e.message || (e.reason && e.reason.message) || "";
      if (/ChunkLoadError|Failed to fetch dynamically imported module/i.test(msg)) {
        window.location.reload();
      }
    };
    window.addEventListener('error', handleChunkError, true);
    window.addEventListener('unhandledrejection', handleChunkError);

    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      deferredPromptRef.current = e;
      setShowInstallOverlay(true);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);

    const isIos = /iphone|ipad|ipod/.test(window.navigator.userAgent.toLowerCase());
    const isInStandaloneMode = ('standalone' in window.navigator && window.navigator.standalone) || 
                               window.matchMedia('(display-mode: standalone)').matches;
    if (isIos && !isInStandaloneMode) {
      setTimeout(() => setShowIosTooltip(true), 2000);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener('error', handleChunkError, true);
      window.removeEventListener('unhandledrejection', handleChunkError);
    };
  }, []);

  const applyUpdate = () => {
    if (waitingWorkerRef.current) {
      waitingWorkerRef.current.postMessage({ type: "SKIP_WAITING" });
    }
  };

  const manualCheckForUpdate = async () => {
    if ("serviceWorker" in navigator) {
      setUpdateStatus("Checking...");
      try {
        const registration = await navigator.serviceWorker.ready;
        await registration.update();
        setTimeout(() => {
          setUpdateStatus((prev) => prev === "Checking..." ? "App is up to date 🚀" : prev);
          setTimeout(() => setUpdateStatus(""), 3000);
        }, 1500);
      } catch (err) {
        setUpdateStatus("Check failed.");
        setTimeout(() => setUpdateStatus(""), 3000);
      }
    }
  };

  const handleAndroidInstall = async () => {
    if (deferredPromptRef.current) {
      deferredPromptRef.current.prompt();
      await deferredPromptRef.current.userChoice;
      deferredPromptRef.current = null;
      setShowInstallOverlay(false);
    }
  };

  const startCamera = async () => {
    try {
      setRawImage(null);
      setUploadedImage(null);
      setInputMode("camera");
      setShowResults(false);
      setStatusMsg("Accessing camera...");
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        setCameraActive(true);
        setStatusMsg("Align card in the box and tap 📸");
      }
    } catch (err) {
      setStatusMsg("Camera access denied.");
      setInputMode("idle");
    }
  };

  const stopCameraStream = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      videoRef.current.srcObject.getTracks().forEach(track => track.stop());
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  const takePicture = () => {
    setStatusMsg("Analyzing image... Please wait.");
    setStatusColor("var(--accent-green)");
    setShowResults(false);
    setIsLoading(true);
    
    if (videoRef.current) {
        videoRef.current.style.opacity = "0.3";
        setTimeout(() => { if (videoRef.current) videoRef.current.style.opacity = "1"; }, 150);
        videoRef.current.pause(); 
    }
    
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    
    runOCRAndExtract(canvas.toDataURL("image/png")); 
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    stopCameraStream();
    const reader = new FileReader();
    reader.onload = (event) => {
      setRawImage(event.target.result);
      setInputMode("cropping");
      setShowResults(false);
      setStatusMsg("Drag the edges to outline the card.");
      setStatusColor("var(--text-muted)");
    };
    reader.readAsDataURL(file);
    e.target.value = ""; 
  };

  // RESTORED: Rotate function
  const handleRotateRight = () => {
    if (cropperRef.current?.cropper) {
      cropperRef.current.cropper.rotate(90);
    }
  };

  const confirmCrop = () => {
    const croppedCanvas = cropperRef.current?.cropper.getCroppedCanvas({ maxWidth: 1500, maxHeight: 1500 });
    if (croppedCanvas) {
      setUploadedImage(croppedCanvas.toDataURL("image/jpeg", 0.9));
      setInputMode("uploaded");
      setStatusMsg("Image ready. Tap 'Process Image'.");
    }
  };

  // RESTORED: Cancel Action (resets UI gracefully without a hard reload)
  const cancelAction = () => {
    stopCameraStream();
    setRawImage(null);
    setUploadedImage(null);
    setInputMode("idle");
    setStatusMsg("Ready to scan");
    setStatusColor("var(--accent-green)");
    setShowResults(false);
    setIsLoading(false);
  };

  const runOCRAndExtract = async (imageData) => {
    setStatusMsg("Scanning card and organizing data...");
    setIsLoading(true);
    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000"}/extract`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_base64: imageData }) 
      });

      if (!response.ok) throw new Error("Backend processing failed");

      const data = await response.json();
      
      const parseArrayField = (obj, keys) => {
        let res = [];
        keys.forEach(k => {
          if (obj[k]) {
            if (Array.isArray(obj[k])) res = res.concat(obj[k]);
            else if (typeof obj[k] === 'string') res = res.concat(obj[k].split(',').map(s => s.trim()));
          }
        });
        res = [...new Set(res)].filter(i => i !== "");
        return res.length > 0 ? res : [""];
      };

      setFormData({
        name: data.name || "", 
        title: data.title || data.designation || data.job_title || "", 
        company: data.company || data.organization || "",
        phones: parseArrayField(data, ['phones', 'phone', 'office_phone', 'mobile', 'cell', 'telephone']), 
        emails: parseArrayField(data, ['emails', 'email', 'email_address'])
      });
      
      setShowResults(true);
      setIsLoading(false);
      setStatusColor("var(--accent-green)");
      setStatusMsg("Scan successful!");
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    } catch (error) {
      setStatusMsg("Scan failed. Please try again.");
      setStatusColor("#ef4444");
      setIsLoading(false);
      if (videoRef.current) videoRef.current.play(); 
    }
  };

  const handleInputChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });
  
  const handleArrayChange = (f, i, v) => {
    const arr = [...formData[f]]; arr[i] = v;
    setFormData({ ...formData, [f]: arr });
  };
  
  const addArrayField = (f) => setFormData({ ...formData, [f]: [...formData[f], ""] });
  
  const removeArrayField = (f, i) => {
    const arr = formData[f].filter((_, idx) => idx !== i);
    setFormData({ ...formData, [f]: arr.length > 0 ? arr : [""] });
  };

  const downloadVCard = () => {
    const { name, title, company, phones, emails } = formData;
    let vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:${name}\nORG:${company}\nTITLE:${title}\n`;
    phones.forEach(p => { if(p.trim()) vcard += `TEL;TYPE=WORK,VOICE:${p.trim()}\n`; });
    emails.forEach(e => { if(e.trim()) vcard += `EMAIL;TYPE=PREF,INTERNET:${e.trim()}\n`; });
    vcard += `END:VCARD`;
    
    const blob = new Blob([vcard], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = `${name.replace(/\s+/g, '_') || 'Contact'}.vcf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <header className="top-nav">
        <div className="logo">
          <span className="status-dot"></span>
          <h1>TCY CardScanner</h1>
        </div>
      </header>

      {updateAvailable && (
        <div className="update-banner">
          <p>Update available!</p>
          <button className="primary-btn" onClick={applyUpdate}>Update Now</button>
        </div>
      )}

      <main>
        <div className="camera-wrapper">
          {inputMode === "cropping" && rawImage && (
            <div className="cropper-container" style={{ width: '100%', height: '350px' }}>
              <Cropper
                src={rawImage}
                style={{ height: "350px", width: "100%" }}
                initialAspectRatio={NaN} 
                guides={true}
                ref={cropperRef}
                viewMode={1}
                dragMode="crop"
                background={false}
                autoCropArea={0.8}
                responsive={true}
                checkCrossOrigin={false} 
              />
            </div>
          )}
          
          {inputMode === "uploaded" && uploadedImage && (
            <img src={uploadedImage} alt="Card" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          )}
          
          <video ref={videoRef} playsInline autoPlay muted style={{ display: cameraActive ? "block" : "none" }}></video>
          <canvas ref={canvasRef} style={{ display: "none" }}></canvas>
          
          {inputMode === "camera" && (
            <div className="scan-overlay">
              <div className="target-box">
                <button className="overlay-capture-btn" onClick={takePicture}>📸</button>
              </div>
            </div>
          )}
          
          {inputMode === "idle" && (
            <div className="scan-overlay">
              <div className="target-box">
                <p className="overlay-text">Tap "Start Camera" or "Upload" below</p>
              </div>
            </div>
          )}

          {isLoading && (
            <div className="scanning-overlay"><div className="laser-line"></div></div>
          )}
        </div>
        
        <div className="status-container">
          <p style={{ color: statusColor }}>{statusMsg}</p>
        </div>

        {showResults && (
          <div ref={resultsRef} className="results-card">
            <h3>Contact Details</h3>
            {['name', 'title', 'company'].map(f => (
              <div className="input-group" key={f}>
                <label>{f.toUpperCase()}</label>
                <input type="text" name={f} value={formData[f]} onChange={handleInputChange} />
              </div>
            ))}

            <div className="input-group">
                <label>PHONE NUMBERS</label>
                {formData.phones.map((p, i) => (
                    <div key={`p-${i}`} style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px', width: '100%' }}>
                      <input type="tel" value={p} onChange={(e) => handleArrayChange('phones', i, e.target.value)} style={{ flex: 1, minWidth: 0 }} />
                      {formData.phones.length > 1 && (
                        <button className="text-btn" onClick={() => removeArrayField('phones', i)} style={{ color: '#ef4444', padding: '0 8px', fontSize: '18px', fontWeight: 'bold' }}>✕</button>
                      )}
                    </div>
                ))}
                <button className="text-btn" onClick={() => addArrayField('phones')} style={{ padding: 0, textAlign: 'left', fontSize: '14px' }}>+ Add another phone</button>
            </div>

            <div className="input-group">
                <label>EMAIL ADDRESSES</label>
                {formData.emails.map((e, i) => (
                    <div key={`e-${i}`} style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px', width: '100%' }}>
                      <input type="email" value={e} onChange={(e) => handleArrayChange('emails', i, e.target.value)} style={{ flex: 1, minWidth: 0 }} />
                      {formData.emails.length > 1 && (
                        <button className="text-btn" onClick={() => removeArrayField('emails', i)} style={{ color: '#ef4444', padding: '0 8px', fontSize: '18px', fontWeight: 'bold' }}>✕</button>
                      )}
                    </div>
                ))}
                <button className="text-btn" onClick={() => addArrayField('emails')} style={{ padding: 0, textAlign: 'left', fontSize: '14px' }}>+ Add another email</button>
            </div>

            <button className="primary-btn secondary-style" onClick={downloadVCard} style={{ marginTop: '20px' }}>Save to Contacts</button>
          </div>
        )}

        <div className="bottom-controls">
          {inputMode === "idle" && (
            <>
              <div className="btn-row">
                <button className="primary-btn" onClick={startCamera}>Start Camera</button>
                <button className="primary-btn secondary-style" onClick={() => fileInputRef.current?.click()}>Upload</button>
              </div>
              <input type="file" ref={fileInputRef} hidden accept="image/*" onChange={handleFileUpload} />
            </>
          )}

          {/* RESTORED: Cropping UI with Rotate Button */}
          {inputMode === "cropping" && (
            <>
               <div className="crop-controls">
                 <button className="icon-btn" onClick={handleRotateRight} aria-label="Rotate Right">
                    ↻ Rotate
                 </button>
                 <button className="primary-btn" style={{ margin: 0 }} onClick={confirmCrop}>
                    Confirm Crop
                 </button>
               </div>
               <button className="text-btn" onClick={cancelAction}>Cancel</button>
            </>
          )}

          {inputMode === "uploaded" && !showResults && (
            <>
              <button className="primary-btn" onClick={() => runOCRAndExtract(uploadedImage)}>Process Image</button>
              <button className="text-btn" onClick={cancelAction}>Cancel</button>
            </>
          )}

          {inputMode === "camera" && !showResults && (
             <button className="text-btn" onClick={cancelAction}>Cancel Camera</button>
          )}
          
          {showResults && (
              <button className="text-btn" onClick={cancelAction}>Scan Another Card</button>
          )}
        </div>
      </main>

      {showInstallOverlay && (
        <div className="install-overlay">
          <div className="install-card">
            <h2>📲 Install CardScanner</h2>
            <p>For the camera to work perfectly and to use the app offline, please install it to your home screen.</p>
            <button className="primary-btn" onClick={handleAndroidInstall}>Install App Now</button>
            <button className="text-btn" onClick={() => setShowInstallOverlay(false)}>Use in Browser</button>
          </div>
        </div>
      )}

      {showIosTooltip && (
        <div className="ios-install-tooltip">
          <button className="close-btn" onClick={() => setShowIosTooltip(false)}>&times;</button>
          <p>Install <strong>CardScanner</strong> on your iPhone for offline access.</p>
          <div className="tooltip-arrow"></div>
        </div>
      )}

      <footer className="app-version">
        <div>v1.2.1</div>
        <button className="text-btn" onClick={manualCheckForUpdate} disabled={updateStatus === "Checking..."} style={{ fontSize: '12px', marginTop: '4px', padding: '4px 8px' }}>
          {updateStatus || "Check for updates"}
        </button>
      </footer>
    </>
  );
}