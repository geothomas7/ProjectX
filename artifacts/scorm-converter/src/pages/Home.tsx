import { useState, useCallback, useRef, useEffect } from "react";
import { UploadCloud, FileType, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { 
  useCreateScormJob, 
  useProcessScormJob, 
  useGetScormJob, 
  useRequestScormDownload 
} from "@workspace/api-client-react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
const ALLOWED_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
];

function formatBytes(bytes: number, decimals = 2) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

const formSchema = z.object({
  email: z.string().email("Please enter a valid email address."),
  courseTitle: z.string().min(1, "Course title is required.").max(200, "Maximum 200 characters."),
  scormVersion: z.enum(["1.2", "2004"], {
    required_error: "Please select a SCORM version.",
  }),
});

export default function Home() {
  const { toast } = useToast();
  
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const createJob = useCreateScormJob();
  const processJob = useProcessScormJob();
  const requestDownload = useRequestScormDownload();

  const { data: job, error: jobError } = useGetScormJob(jobId || "", {
    query: {
      enabled: !!jobId,
      refetchInterval: (query) => {
        const status = query.state.data?.status;
        if (status === "ready" || status === "failed" || status === "expired") {
          return false;
        }
        return 1500;
      },
    },
  });

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: "",
      courseTitle: "",
      scormVersion: "1.2",
    },
  });

  const handleFileSelect = (selectedFile: File) => {
    setUploadError(null);
    setJobId(null);
    setUploadProgress(0);

    if (!ALLOWED_TYPES.includes(selectedFile.type)) {
      toast({
        title: "Invalid file type",
        description: "Please upload a PDF, PPTX, or DOCX file.",
        variant: "destructive",
      });
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE) {
      toast({
        title: "File too large",
        description: "Maximum file size is 50MB.",
        variant: "destructive",
      });
      return;
    }

    setFile(selectedFile);
    
    // Set default course title
    const nameWithoutExt = selectedFile.name.replace(/\.[^/.]+$/, "");
    form.setValue("courseTitle", nameWithoutExt);
    
    startUpload(selectedFile);
  };

  const startUpload = async (fileToUpload: File) => {
    setIsUploading(true);
    setUploadError(null);

    try {
      const jobData = await createJob.mutateAsync({
        data: {
          filename: fileToUpload.name,
          contentType: fileToUpload.type,
          sizeBytes: fileToUpload.size,
        },
      });

      setJobId(jobData.jobId);

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", jobData.uploadURL, true);
        xhr.setRequestHeader("Content-Type", fileToUpload.type);

        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) {
            const percentComplete = (e.loaded / e.total) * 100;
            setUploadProgress(percentComplete);
          }
        };

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new Error("Upload failed"));
          }
        };

        xhr.onerror = () => reject(new Error("Network error during upload"));
        xhr.send(fileToUpload);
      });

      await processJob.mutateAsync({ jobId: jobData.jobId });
      
    } catch (err: any) {
      console.error(err);
      setUploadError(err.message || "Failed to upload file");
      setJobId(null);
      setFile(null);
    } finally {
      setIsUploading(false);
    }
  };

  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    if (!jobId) return;

    try {
      const response = await requestDownload.mutateAsync({
        jobId,
        data: {
          email: values.email,
          courseTitle: values.courseTitle,
          scormVersion: values.scormVersion as "1.2" | "2004",
        },
      });

      window.location.href = response.downloadURL;
      
      toast({
        title: "Download Started",
        description: "Your SCORM package is being downloaded.",
      });
    } catch (err: any) {
      toast({
        title: "Download Failed",
        description: err.message || "Could not generate the download link.",
        variant: "destructive",
      });
    }
  };

  const resetState = () => {
    setFile(null);
    setJobId(null);
    setUploadProgress(0);
    setUploadError(null);
    form.reset({
      email: form.getValues("email"),
      courseTitle: "",
      scormVersion: "1.2",
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-background selection:bg-primary/20">
      {/* Header */}
      <header className="w-full py-6 px-6 sm:px-12 flex items-center justify-between border-b border-border/50 bg-card/50 backdrop-blur-sm sticky top-0 z-10">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-md bg-primary flex items-center justify-center text-primary-foreground font-bold text-xl">
            S
          </div>
          <span className="font-semibold text-lg tracking-tight text-foreground">
            Free SCORM Converter
          </span>
        </div>
        <div className="text-sm font-medium text-muted-foreground hidden sm:block hover:text-foreground transition-colors cursor-pointer">
          <a href="/">AI Course Builder</a>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-12 md:py-24 flex flex-col gap-16">
        
        {/* Hero Section */}
        <section className="text-center space-y-6 max-w-2xl mx-auto">
          <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-foreground leading-tight">
            Convert any Document to <span className="text-primary">SCORM</span> Instantly
          </h1>
          <p className="text-lg text-muted-foreground leading-relaxed">
            Turn your PDF, PowerPoint, or Word documents into compliant SCORM 1.2 or 2004 packages in seconds. Perfect for last-minute requests. Free forever, no account required.
          </p>
        </section>

        {/* Core Interaction Area */}
        <section className="w-full bg-card rounded-2xl border shadow-sm p-6 sm:p-10 relative overflow-hidden">
          {(!file && !jobId) && (
            <div 
              className={`border-2 border-dashed rounded-xl p-12 flex flex-col items-center justify-center text-center transition-colors duration-200 cursor-pointer ${
                isDragging ? "border-primary bg-primary/5" : "border-muted-foreground/20 hover:border-primary/50 hover:bg-muted/50"
              }`}
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  handleFileSelect(e.dataTransfer.files[0]);
                }
              }}
              onClick={() => {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = '.pdf,.pptx,.docx';
                input.onchange = (e) => {
                  const target = e.target as HTMLInputElement;
                  if (target.files && target.files.length > 0) {
                    handleFileSelect(target.files[0]);
                  }
                };
                input.click();
              }}
            >
              <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-6">
                <UploadCloud className="w-8 h-8 text-primary" />
              </div>
              <h3 className="text-xl font-semibold mb-2">Drag and drop your file here</h3>
              <p className="text-muted-foreground mb-6 max-w-sm">
                Supports PDF, PPTX, and DOCX up to 50MB. Files are securely processed and automatically deleted after 24 hours.
              </p>
              <Button size="lg" className="rounded-full px-8 shadow-sm">
                Browse Files
              </Button>
            </div>
          )}

          {(file || jobId) && (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
              
              {/* Status Header */}
              <div className="flex items-start justify-between mb-8 pb-8 border-b">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center shrink-0">
                    <FileType className="w-6 h-6 text-muted-foreground" />
                  </div>
                  <div className="overflow-hidden">
                    <h3 className="font-semibold text-lg truncate max-w-[200px] sm:max-w-xs">{file?.name || job?.originalFilename}</h3>
                    <p className="text-sm text-muted-foreground">
                      {file ? formatBytes(file.size) : "Processing..."}
                    </p>
                  </div>
                </div>
                
                <Button variant="ghost" size="sm" onClick={resetState} disabled={isUploading || requestDownload.isPending}>
                  Cancel
                </Button>
              </div>

              {/* Uploading State */}
              {isUploading && (
                <div className="space-y-4 py-8">
                  <div className="flex justify-between text-sm font-medium">
                    <span className="text-muted-foreground">Uploading document...</span>
                    <span>{Math.round(uploadProgress)}%</span>
                  </div>
                  <Progress value={uploadProgress} className="h-2" />
                </div>
              )}

              {/* Processing State */}
              {job && job.status !== "ready" && job.status !== "failed" && !isUploading && (
                <div className="flex flex-col items-center justify-center py-12 text-center space-y-4">
                  <Loader2 className="w-10 h-10 text-primary animate-spin" />
                  <h4 className="text-lg font-medium">Converting to SCORM</h4>
                  <p className="text-sm text-muted-foreground max-w-sm">
                    We are processing your file and generating preview thumbnails. This usually takes 10-30 seconds.
                  </p>
                </div>
              )}

              {/* Failed State */}
              {((job && job.status === "failed") || uploadError) && (
                <div className="flex flex-col items-center justify-center py-12 text-center space-y-4">
                  <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center">
                    <AlertCircle className="w-8 h-8 text-destructive" />
                  </div>
                  <h4 className="text-lg font-medium text-destructive">Processing Failed</h4>
                  <p className="text-sm text-muted-foreground max-w-md">
                    {uploadError || job?.errorMessage || "An unexpected error occurred during conversion."}
                  </p>
                  <Button variant="outline" className="mt-4" onClick={resetState}>
                    Try another file
                  </Button>
                </div>
              )}

              {/* Ready State */}
              {job && job.status === "ready" && (
                <div className="grid md:grid-cols-2 gap-10">
                  
                  {/* Left Column: Form */}
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <div className="inline-flex items-center gap-2 text-sm font-medium text-emerald-600 bg-emerald-50 px-3 py-1 rounded-full mb-2">
                        <CheckCircle2 className="w-4 h-4" />
                        Conversion Successful
                      </div>
                      <h3 className="text-2xl font-bold">Download Package</h3>
                      <p className="text-sm text-muted-foreground">
                        Enter your details to receive your SCORM ZIP file immediately.
                      </p>
                    </div>

                    <Form {...form}>
                      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
                        <FormField
                          control={form.control}
                          name="courseTitle"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Course Title</FormLabel>
                              <FormControl>
                                <Input placeholder="e.g. Q3 Security Compliance" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control}
                          name="email"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Work Email</FormLabel>
                              <FormControl>
                                <Input type="email" placeholder="jane@company.com" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control}
                          name="scormVersion"
                          render={({ field }) => (
                            <FormItem className="space-y-3">
                              <FormLabel>SCORM Format</FormLabel>
                              <FormControl>
                                <RadioGroup
                                  onValueChange={field.onChange}
                                  defaultValue={field.value}
                                  className="flex gap-4"
                                >
                                  <FormItem className="flex items-center space-x-2 space-y-0 border rounded-lg p-4 flex-1 cursor-pointer hover:bg-muted/50 transition-colors [&:has([data-state=checked])]:border-primary [&:has([data-state=checked])]:bg-primary/5">
                                    <FormControl>
                                      <RadioGroupItem value="1.2" />
                                    </FormControl>
                                    <FormLabel className="font-normal cursor-pointer text-base w-full">
                                      SCORM 1.2
                                    </FormLabel>
                                  </FormItem>
                                  <FormItem className="flex items-center space-x-2 space-y-0 border rounded-lg p-4 flex-1 cursor-pointer hover:bg-muted/50 transition-colors [&:has([data-state=checked])]:border-primary [&:has([data-state=checked])]:bg-primary/5">
                                    <FormControl>
                                      <RadioGroupItem value="2004" />
                                    </FormControl>
                                    <FormLabel className="font-normal cursor-pointer text-base w-full">
                                      SCORM 2004
                                    </FormLabel>
                                  </FormItem>
                                </RadioGroup>
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <Button 
                          type="submit" 
                          size="lg" 
                          className="w-full rounded-lg text-base h-12"
                          disabled={requestDownload.isPending}
                        >
                          {requestDownload.isPending && <Loader2 className="w-5 h-5 mr-2 animate-spin" />}
                          Download SCORM Package
                        </Button>
                      </form>
                    </Form>
                  </div>

                  {/* Right Column: Previews */}
                  <div className="bg-muted/30 rounded-xl p-6 border flex flex-col h-[550px]">
                    <div className="flex items-center justify-between mb-4 shrink-0">
                      <h4 className="font-semibold">Slide Preview</h4>
                      <span className="text-xs font-medium text-muted-foreground bg-muted px-2 py-1 rounded-md border">
                        {job.pageCount} Pages
                      </span>
                    </div>
                    <div className="flex-1 overflow-y-auto pr-2 -mr-2 space-y-4 rounded-md">
                      {job.thumbnailURLs.map((url, i) => (
                        <div key={i} className="rounded-lg border bg-card overflow-hidden shadow-sm">
                          <div className="bg-muted/50 px-3 py-2 border-b text-xs font-medium text-muted-foreground flex justify-between">
                            <span>Slide {i + 1}</span>
                          </div>
                          <img src={url} alt={`Slide ${i + 1}`} className="w-full h-auto block" loading="lazy" />
                        </div>
                      ))}
                    </div>
                  </div>

                </div>
              )}
            </div>
          )}

        </section>

        {/* FAQ Section */}
        <section className="max-w-3xl mx-auto w-full pt-12 border-t border-border/60">
          <h2 className="text-2xl font-bold mb-8 text-center">Frequently Asked Questions</h2>
          <div className="space-y-6">
            <div>
              <h4 className="font-semibold text-lg mb-2">How does it work?</h4>
              <p className="text-muted-foreground leading-relaxed">
                We convert your document into high-quality static images and wrap them in a standard SCORM player structure. This ensures maximum compatibility across all Learning Management Systems.
              </p>
            </div>
            <div>
              <h4 className="font-semibold text-lg mb-2">What happens to animations and transitions?</h4>
              <p className="text-muted-foreground leading-relaxed">
                Because we render documents to static slides to ensure 100% LMS compatibility, complex animations and transitions in source decks (like PowerPoint) are flattened to static images.
              </p>
            </div>
            <div>
              <h4 className="font-semibold text-lg mb-2">Is my data secure?</h4>
              <p className="text-muted-foreground leading-relaxed">
                Yes. Your files are processed securely and are automatically deleted from our servers 24 hours after upload. We do not use your documents to train any models.
              </p>
            </div>
            <div>
              <h4 className="font-semibold text-lg mb-2">Which SCORM version should I choose?</h4>
              <p className="text-muted-foreground leading-relaxed">
                SCORM 1.2 is the older, more widely supported standard and is the safest bet if you aren't sure. SCORM 2004 offers better tracking and sequencing if your LMS fully supports it.
              </p>
            </div>
          </div>
        </section>

        {/* Soft Promote */}
        <section className="bg-primary/5 border border-primary/10 rounded-2xl p-8 md:p-12 text-center max-w-3xl mx-auto w-full">
          <h3 className="text-2xl font-bold mb-4">Want to build interactive courses with AI?</h3>
          <p className="text-muted-foreground mb-8 max-w-lg mx-auto">
            Converting PDFs is great for last-minute requests, but what if you could generate fully interactive, beautiful courses in minutes?
          </p>
          <Button asChild variant="default" size="lg" className="rounded-full shadow-md px-8">
            <a href="/">Try AI Course Builder for Free</a>
          </Button>
        </section>

      </main>

      {/* Footer */}
      <footer className="w-full py-8 text-center text-sm text-muted-foreground border-t mt-auto bg-muted/20">
        <p className="mb-2">
          &copy; {new Date().getFullYear()} <a href="/" className="hover:text-foreground hover:underline transition-colors font-medium">AI Course Builder</a>. All rights reserved.
        </p>
      </footer>
    </div>
  );
}
