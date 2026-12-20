const path = require('node:path');
const Tesseract = require('tesseract.js');
const cloudinary = require('cloudinary').v2;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

async function readPDF(buffer, useDocument) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const root = path.dirname(require.resolve('pdfjs-dist/package.json'));
  const loading = getDocument({
    data: Uint8Array.from(buffer),
    standardFontDataUrl: path.join(root, 'standard_fonts') + path.sep,
    cMapUrl: path.join(root, 'cmaps') + path.sep,
    wasmUrl: path.join(root, 'wasm') + path.sep,
    useWorkerFetch: false,
    isEvalSupported: false,
    maxImageSize: 25_000_000
  });

  try {
    const document = await loading.promise;
    return await useDocument(document);
  } finally {
    await loading.destroy();
  }
}

/**
 * PDFService - Handles PDF processing, OCR, and text extraction
 * Comprehensive service for certificate processing including extraction, conversion, and analysis
 */
class PDFService {
  static _worker = null;

  static getWorker() {
    if (!this._worker) {
      this._worker = Tesseract.createWorker('eng').catch(error => {
        this._worker = null;
        throw error;
      });
    }
    return this._worker;
  }

  /**
   * Extract text from PDF buffer
   */
  static async extractTextFromPDF(pdfBuffer) {
    try {
      return await readPDF(pdfBuffer, async document => {
        const parts = [];
        for (let number = 1; number <= document.numPages; number++) {
          const page = await document.getPage(number);
          const content = await page.getTextContent();
          parts.push(content.items.filter(item => typeof item.str === 'string').map(item => item.str).join(' '));
          page.cleanup();
        }
        const text = parts.join(' ').replace(/\s+/g, ' ').trim();
        return { success: true, text, metadata: { pages: document.numPages } };
      });
    } catch (error) {
      console.warn('Unable to extract certificate PDF text:', error.message);
      return { success: true, text: '', metadata: { pages: 0, error: error.message } };
    }
  }

  /**
   * Perform OCR on image buffer
   */
  static async performOCR(imageBuffer, mimeType) {
    try {
      console.log('🔍 Performing OCR on image...', 'MIME type:', mimeType);
      
      // Handle null/undefined mimeType
      const type = mimeType || 'application/pdf';
      
      if (type === 'application/pdf' || type.includes('pdf')) {
        return await this.extractTextFromPDF(imageBuffer);
      } else if (type && type.startsWith('image/')) {
        try {
          const worker = await this.getWorker();
          const { data: { text } } = await worker.recognize(imageBuffer);
          
          console.log('✅ OCR completed, text length:', text.length);
          return {
            success: true,
            text: text.trim()
          };
        } catch (ocrError) {
          console.warn('⚠️ OCR with worker failed, returning empty text:', ocrError.message);
          // If OCR fails, return empty text but mark as success for graceful degradation
          return {
            success: true,
            text: ''
          };
        }
      } else {
        throw new Error(`Unsupported file type: ${mimeType}`);
      }
    } catch (error) {
      console.error('❌ OCR failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Parse certificate text from OCR results
   */
  static parseCertificateText(text) {
    console.log('🔍 Parsing certificate text...');
    
    const extractedData = {
      title: '',
      issuer: '',
      issueDate: '',
      credentialId: '',
      credentialUrl: '',
      verificationUrl: '',
      skills: [],
      description: ''
    };

    let cleanText = text
      .replace(/\s+/g, ' ')
      .replace(/\n\s*\n/g, '\n')
      .replace(/[^\x20-\x7E\n]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    
    console.log('📝 Cleaned text length:', cleanText.length);

    // Extract title - multiple patterns
    const titlePatterns = [
      /Specialization\s+([A-Z][^.!?\n]{10,50})(?:\s+This)/i,
      /(?:has successfully completed|has been awarded|successfully completed).*?(?:the online, non-credit Specialization|Specialization)\s+([A-Z][^.!?\n]{10,50})(?:\s+This|$)/i,
      /(?:Certificate|Completion|Award).*?([A-Z][^.!?\n]{10,50})(?:\s+This|$)/i,
      /([A-Z][^.!?\n]{10,50})(?:\s+Specialization|\s+Course|\s+Program)/i,
      /(?:This is to certify that|Certificate of Completion|Certificate of Achievement).*?([A-Z][^.!?\n]{10,50})(?:\s+This|$)/i
    ];

    for (const pattern of titlePatterns) {
      const match = cleanText.match(pattern);
      if (match && match[1] && match[1].trim().length > 5) {
        extractedData.title = match[1].trim();
        console.log('✅ Title extracted:', extractedData.title);
        break;
      }
    }

    // Extract issuer
    const issuerPatterns = [
      /(IBM Skills Network)/i,
      /(IBM Corporation)/i,
      /(Coursera|Coursera Inc\.?)/i,
      /(Google|Microsoft|Amazon|AWS|Oracle|Adobe|Salesforce)/i,
      /(?:University|College|Institute|School).*?([A-Z][^.!?\n]{2,50})/i,
      /(?:from|by|issued by|awarded by)\s*([A-Z][^.!?\n]{2,50})/i
    ];
    
    for (const pattern of issuerPatterns) {
      const match = cleanText.match(pattern);
      if (match) {
        extractedData.issuer = (match[1] || match[0]).trim();
        console.log('✅ Issuer extracted:', extractedData.issuer);
        break;
      }
    }

    // Extract date
    const datePatterns = [
      /(\d{1,2}-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*-\d{4})/i,
      /(?:date|issued|completed|awarded).*?(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i,
      /(?:date|issued|completed|awarded).*?(\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2})/i,
      /(?:date|issued|completed|awarded).*?(\w+ \d{1,2},? \d{4})/i
    ];

    for (const pattern of datePatterns) {
      const match = cleanText.match(pattern);
      if (match) {
        extractedData.issueDate = this.formatDate(match[1]);
        console.log('✅ Date extracted:', match[1], '-> formatted:', extractedData.issueDate);
        break;
      }
    }

    // Extract credential ID
    const credentialPatterns = [
      /coursera\.org\/verify\/(?:specialization|course|certificate)\/([A-Z0-9]{10,20})/i,
      /specializat\s*ion\/([A-Z0-9]{10,20})/i,
      /([A-Z0-9]{10,20})(?:\s*$)/i,
      /verify.*?([A-Z0-9]{10,20})/i
    ];

    for (const pattern of credentialPatterns) {
      const match = cleanText.match(pattern);
      if (match) {
        extractedData.credentialId = match[1];
        console.log('✅ Credential ID extracted:', extractedData.credentialId);
        break;
      }
    }

    // Extract skills/technologies
    const skillKeywords = [
      'python', 'javascript', 'react', 'node', 'machine learning', 'ai', 'data science', 
      'cloud', 'aws', 'azure', 'docker', 'kubernetes', 'sql', 'database', 'web development',
      'mobile development', 'cybersecurity', 'devops', 'blockchain', 'tensorflow', 'pytorch',
      'java', 'c++', 'golang', 'rust', 'typescript', 'php', 'ruby', 'swift', 'kotlin',
      'api', 'rest', 'graphql', 'mongodb', 'postgresql', 'redis', 'elasticsearch'
    ];
    
    extractedData.skills = skillKeywords.filter(skill => 
      cleanText.toLowerCase().includes(skill)
    );

    // Extract verification URL
    const urlPatterns = [
      /(https?:\/\/coursera\.org\/verify\/specializat\s*ion\/[A-Z0-9]+)/i,
      /(coursera\.org\/verify\/specializat\s*ion\/[A-Z0-9]+)/i,
      /(https?:\/\/[^\s]+verify[^\s]*)/i,
      /(https?:\/\/[^\s]+)/i
    ];
    
    for (const pattern of urlPatterns) {
      const match = cleanText.match(pattern);
      if (match) {
        let url = match[1] || match[0];
        url = url.replace(/specializat\s+ion/g, 'specialization');
        url = url.replace(/\s+/g, '');
        extractedData.credentialUrl = url;
        extractedData.verificationUrl = url;
        console.log('✅ Verification URL extracted:', extractedData.credentialUrl);
        break;
      }
    }

    // Store first 500 chars as description
    extractedData.description = cleanText.substring(0, 500);

    console.log('✅ Certificate parsing completed');
    return extractedData;
  }

  /**
   * Format date string to YYYY-MM-DD format
   */
  static formatDate(dateString) {
    try {
      if (dateString.match(/^\d{1,2}-[A-Za-z]{3,}-\d{4}$/)) {
        const parts = dateString.split('-');
        const day = parts[0].padStart(2, '0');
        const month = parts[1];
        const year = parts[2];
        
        const monthNames = {
          'Jan': '01', 'Feb': '02', 'Mar': '03', 'Apr': '04', 'May': '05', 'Jun': '06',
          'Jul': '07', 'Aug': '08', 'Sep': '09', 'Oct': '10', 'Nov': '11', 'Dec': '12'
        };
        
        const monthNum = monthNames[month.charAt(0).toUpperCase() + month.slice(1, 3).toLowerCase()];
        if (monthNum) {
          return `${year}-${monthNum}-${day}`;
        }
      }
      
      // Try other formats
      const date = new Date(dateString);
      if (!isNaN(date.getTime())) {
        return date.toISOString().split('T')[0];
      }
      
      return '';
    } catch (error) {
      console.error('Date format error:', error);
      return '';
    }
  }

  /**
   * Process certificate file end-to-end
   */
  static async processCertificateFile(file, filename) {
    try {
      // Handle both file objects and buffers
      const originalname = file.originalname || filename || 'certificate.pdf';
      const buffer = file.buffer || file;
      const mimetype = file.mimetype || 'application/pdf';
      
      console.log('📋 Processing certificate file:', originalname);
      
      // First try to extract from filename as fallback data
      const filenameData = this.parseFilename(originalname);
      console.log('📝 Filename parsing result:', filenameData);
      
      // Extract text from file
      const extractionResult = await this.performOCR(buffer, mimetype);
      
      if (!extractionResult.success) {
        return {
          success: false,
          error: extractionResult.error
        };
      }

      // Parse certificate data
      const extractedData = this.parseCertificateText(extractionResult.text);
      
      // Enhance with filename parsing if text extraction didn't work well
      if (!extractedData.title && filenameData.title) {
        extractedData.title = filenameData.title;
      }
      if (!extractedData.issuer && filenameData.issuer) {
        extractedData.issuer = filenameData.issuer;
      }
      if (!extractedData.issueDate && filenameData.issueDate) {
        extractedData.issueDate = filenameData.issueDate;
      }
      
      return {
        success: true,
        extractedData,
        text: extractionResult.text
      };
    } catch (error) {
      console.error('❌ File processing failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Parse filename for certificate data (fallback)
   */
  static parseFilename(filename) {
    console.log('📝 Parsing filename:', filename);
    
    const extractedData = {
      title: '',
      issuer: '',
      issueDate: ''
    };

    try {
      // Remove extension
      const nameWithoutExt = filename.replace(/\.[^/.]+$/, '');
      
      // Common patterns in filenames
      // Format: Certificate_OfCompletion_MachineLearning_Google_2024.pdf
      // Or: Google_Certificate_Python_2023-12-15.pdf
      // Or: Coursera_ML_Certificate_John_Doe_Dec2023.pdf
      
      const parts = nameWithoutExt.split(/[_\-\s]+/).filter(p => p.length > 0);
      
      // Look for known certificate issuers
      const issuers = ['Coursera', 'Google', 'Microsoft', 'Amazon', 'AWS', 'IBM', 'Oracle', 'Adobe', 'Udemy', 'Pluralsight', 'Linkedin'];
      let issuerFound = false;
      for (const issuer of issuers) {
        if (nameWithoutExt.toLowerCase().includes(issuer.toLowerCase())) {
          extractedData.issuer = issuer;
          issuerFound = true;
          break;
        }
      }
      
      // Look for year (4-digit number)
      const yearMatch = nameWithoutExt.match(/(\d{4})/);
      if (yearMatch) {
        extractedData.issueDate = yearMatch[1];
      }
      
      // Try to extract title from longest word or phrase
      const words = parts.filter(p => !issuers.some(i => i.toLowerCase() === p.toLowerCase()) && !/\d{4}/.test(p));
      if (words.length > 0) {
        // Join the longest/first meaningful words as title
        extractedData.title = words.slice(0, Math.min(3, words.length)).join(' ');
      }
      
      console.log('✅ Filename parsed:', extractedData);
      return extractedData;
    } catch (error) {
      console.error('Error parsing filename:', error);
      return extractedData;
    }
  }

  /**
   * Extract first page of PDF as preview image OR process uploaded image directly
   * Handles both PDF files and direct image uploads
   */
  static async extractPDFPreviewImage(pdfBuffer, filename = 'certificate', mimeType = 'application/pdf') {
    try {
      console.log('🖼️ Processing preview image...', 'MIME type:', mimeType);
      
      // If it's already an image file, use it directly
      if (mimeType && mimeType.startsWith('image/')) {
        console.log('📸 Direct image upload detected, using as-is');
        return await this._uploadPreviewImage(pdfBuffer, filename, mimeType);
      }
      
      // Render the actual first page locally.
      if (mimeType === 'application/pdf' || mimeType.includes('pdf')) {
        const png = await this.renderPDFPage(pdfBuffer);
        return await this._uploadPreviewImage(png, filename, 'image/png');
      }
      
      // Fallback: treat as image
      return await this._uploadPreviewImage(pdfBuffer, filename, 'image/png');
    } catch (error) {
      console.error('❌ Preview processing failed:', error.message);
      return {
        success: false,
        error: error.message,
        previewUrl: null
      };
    }
  }

  /**
   * Upload preview image to Cloudinary
   */
  static async _uploadPreviewImage(imageBuffer, filename, mimeType) {
    try {
      const sharp = require('sharp');
      
      // Resize to reasonable preview size
      const resizedBuffer = await sharp(imageBuffer)
        .resize(800, 1200, {
          fit: 'inside',
          withoutEnlargement: true,
          quality: 90
        })
        .png()
        .toBuffer();
      
      // Upload to Cloudinary (if configured). If upload fails or credentials missing,
      // fall back to returning a data URL so the frontend can immediately display a preview.
      let uploadResult = null;
      const hasCloudinaryConfig = process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET && process.env.CLOUDINARY_CLOUD_NAME;
      if (hasCloudinaryConfig) {
        try {
          uploadResult = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({
          resource_type: 'image',
          folder: 'portfolio/certificates/previews',
          public_id: `${filename}_preview_${Date.now()}`,
          format: 'png',
          quality: 90
        }, (error, result) => {
          if (error) reject(error);
          else resolve(result);
        });
        stream.end(resizedBuffer);
          });
        } catch (uploadErr) {
          console.warn('❌ Image upload failed:', uploadErr && uploadErr.message);
          uploadResult = null;
        }
      }

      if (!uploadResult) {
        // Fallback: return data URL for immediate preview without Cloudinary
        const dataUrl = `data:image/png;base64,${resizedBuffer.toString('base64')}`;
        return {
          success: true,
          previewUrl: dataUrl,
          previewPublicId: null,
          previewBytes: resizedBuffer.length
        };
      }
      
      console.log('✅ Preview image uploaded to Cloudinary');
      return {
        success: true,
        previewUrl: uploadResult.secure_url,
        previewPublicId: uploadResult.public_id,
        previewBytes: uploadResult.bytes || null
      };
    } catch (error) {
      console.error('❌ Image upload failed:', error.message);
      return {
        success: false,
        error: error.message,
        previewUrl: null
      };
    }
  }

  static async renderPDFPage(buffer) {
    return readPDF(buffer, async document => {
      const page = await document.getPage(1);
      const original = page.getViewport({ scale: 1 });
      const scale = Math.min(2, 1200 / Math.max(original.width, original.height));
      const viewport = page.getViewport({ scale });
      const { canvas, context } = document.canvasFactory.create(
        Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height))
      );
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      return canvas.toBuffer('image/png');
    });
  }
}

module.exports = PDFService;
