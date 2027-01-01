import { allowAnalysis } from "@/lib/analysisPermission";
import { useEffect, useMemo, useRef, useState } from "react";
import { doc, getDoc, serverTimestamp } from "firebase/firestore";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Dumbbell,
  Loader2,
  Video,
} from "lucide-react";

import { useAuthUser } from "@/auth/mbs-auth";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Seo } from "@/components/Seo";
import { toast } from "@/hooks/use-toast";
import { callCallable } from "@/lib/backend/callBackend";
import { db } from "@/lib/firebase";
import { prepareGymPhoto, sampleGymVideo } from "@/lib/gymCapture";
import {
  chooseNativePhoto,
  dataUrlToImageFile,
  isMediaPickerCancellation,
  takeNativePhoto,
  usesNativePhotoPicker,
} from "@/lib/nativePhoto";
import {
  deriveExerciseEquipment,
  GYM_EQUIPMENT,
  gymProfileEquipment,
  normalizeGymEquipment,
  type GymEquipmentAnalysis,
  type GymEquipmentId,
  type SavedGymLocation,
  type SavedGymProfile,
} from "@/lib/gymEquipment";
import { sanitizeReturnTo } from "@/lib/returnTo";
import { setDoc } from "@/lib/dbWrite";

type CaptureSource = "manual" | "photo" | "video" | "mixed";

const GROUPS = Array.from(new Set(GYM_EQUIPMENT.map((item) => item.group)));

function sourceFor(
  usedAnalysis: boolean,
  mediaKind: "photo" | "video" | null
): CaptureSource {
  if (!usedAnalysis || !mediaKind) return "manual";
  return mediaKind;
}

export default function GymSetup() {
  const { user } = useAuthUser();
  const canSaveOrAnalyze = Boolean(user?.uid);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const videoLibraryInputRef = useRef<HTMLInputElement | null>(null);
  const [selected, setSelected] = useState<Set<GymEquipmentId>>(new Set());
  const [locationName, setLocationName] = useState("");
  const [notes, setNotes] = useState("");
  const [savedProfiles, setSavedProfiles] = useState<SavedGymLocation[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [analysis, setAnalysis] = useState<GymEquipmentAnalysis | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [mediaKind, setMediaKind] = useState<"photo" | "video" | null>(null);
  const [mediaLabel, setMediaLabel] = useState<string | null>(null);
  const returnTo = sanitizeReturnTo(searchParams.get("returnTo"));

  useEffect(() => {
    if (!analysis) return;
    setExpandedGroups(
      new Set(
        GROUPS.filter((group) =>
          analysis.detected.some((entry) =>
            GYM_EQUIPMENT.some(
              (item) => item.id === entry.id && item.group === group
            )
          )
        )
      )
    );
  }, [analysis]);

  useEffect(() => {
    let cancelled = false;
    if (!user?.uid) {
      setLoading(false);
      return () => {
        cancelled = true;
      };
    }
    void getDoc(doc(db, "users", user.uid, "preferences", "gymEquipment"))
      .then((snapshot) => {
        if (cancelled || !snapshot.exists()) return;
        const data = snapshot.data() as Partial<SavedGymProfile>;
        const profiles = Array.isArray(data.profiles)
          ? data.profiles
              .filter(
                (item): item is SavedGymLocation =>
                  Boolean(item) &&
                  typeof item.id === "string" &&
                  typeof item.name === "string" &&
                  Array.isArray(item.inventory)
              )
              .slice(0, 8)
              .map((item) => ({
                ...item,
                inventory: normalizeGymEquipment(item.inventory),
                exerciseEquipment: deriveExerciseEquipment(
                  normalizeGymEquipment(item.inventory)
                ),
                notes: typeof item.notes === "string" ? item.notes : "",
              }))
          : [];
        const legacyInventory = normalizeGymEquipment(data.inventory);
        const migratedProfiles =
          profiles.length || !legacyInventory.length
            ? profiles
            : [
                {
                  id: "saved-gym",
                  name:
                    typeof data.locationName === "string" &&
                    data.locationName.trim()
                      ? data.locationName.trim()
                      : "Saved gym",
                  inventory: legacyInventory,
                  exerciseEquipment: deriveExerciseEquipment(legacyInventory),
                  source: data.source ?? "manual",
                  notes: typeof data.notes === "string" ? data.notes : "",
                },
              ];
        const active =
          migratedProfiles.find((item) => item.id === data.activeProfileId) ??
          migratedProfiles[0];
        setSavedProfiles(migratedProfiles);
        setActiveProfileId(active?.id ?? null);
        setSelected(new Set(active?.inventory ?? legacyInventory));
        setLocationName(
          active?.name ??
            (typeof data.locationName === "string" ? data.locationName : "")
        );
        setNotes(
          active?.notes ?? (typeof data.notes === "string" ? data.notes : "")
        );
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  const selectedList = useMemo(
    () =>
      GYM_EQUIPMENT.filter((item) => selected.has(item.id)).map(
        (item) => item.id
      ),
    [selected]
  );

  const toggle = (id: GymEquipmentId, checked: boolean) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const selectProfile = (profile: SavedGymLocation) => {
    setActiveProfileId(profile.id);
    setLocationName(profile.name);
    setNotes(profile.notes);
    setSelected(new Set(profile.inventory));
    setAnalysis(null);
    setMediaLabel(null);
  };

  const startNewProfile = () => {
    setActiveProfileId(null);
    setLocationName("");
    setNotes("");
    setSelected(new Set());
    setAnalysis(null);
    setMediaLabel(null);
  };

  const analyzeFrames = async (
    frames: string[],
    kind: "photo" | "video",
    label: string
  ) => {
    if (!allowAnalysis(user?.uid, "gym")) return;
    setAnalyzing(true);
    setAnalysis(null);
    setMediaKind(kind);
    setMediaLabel(label);
    try {
      const result = await callCallable<
        { frames: string[] },
        GymEquipmentAnalysis & { reviewRequired?: boolean }
      >("analyzeGymEquipment", { frames });
      setAnalysis(result);
      setSelected(
        new Set(
          result.detected
            .filter((item) => item.confidence >= 0.65)
            .map((item) => item.id)
        )
      );
      toast({
        title: "Draft inventory ready",
        description: "Review every selection before saving it to your plan.",
      });
    } catch (error) {
      toast({
        title: "Could not review that capture",
        description:
          error instanceof Error
            ? error.message
            : "Select your equipment manually instead.",
        variant: "destructive",
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const handlePhotos = async (files: FileList | null) => {
    if (!canSaveOrAnalyze) return;
    const selectedFiles = Array.from(files ?? []).slice(0, 6);
    if (!selectedFiles.length) return;
    setAnalyzing(true);
    try {
      const frames = await Promise.all(selectedFiles.map(prepareGymPhoto));
      await analyzeFrames(
        frames,
        "photo",
        `${selectedFiles.length} gym photo${selectedFiles.length === 1 ? "" : "s"}`
      );
    } catch {
      setAnalyzing(false);
      toast({
        title: "Photos could not be prepared",
        description: "Try clearer photos or use the equipment checklist.",
        variant: "destructive",
      });
    }
  };

  const handleVideo = async (file: File | null) => {
    if (!file || !canSaveOrAnalyze) return;
    setAnalyzing(true);
    try {
      const frames = await sampleGymVideo(file, 5);
      await analyzeFrames(frames, "video", file.name || "Gym walkthrough");
    } catch {
      setAnalyzing(false);
      toast({
        title: "Video could not be prepared",
        description:
          "Keep the walkthrough under 45 seconds, or use a few gym photos.",
        variant: "destructive",
      });
    }
  };

  const handleNativePhoto = async (source: "camera" | "library") => {
    if (!canSaveOrAnalyze) return;
    try {
      const frame =
        source === "camera"
          ? await takeNativePhoto()
          : await chooseNativePhoto();
      const preparedFrame = await prepareGymPhoto(
        await dataUrlToImageFile(frame, `gym-${Date.now()}.jpg`)
      );
      await analyzeFrames(
        [preparedFrame],
        "photo",
        source === "camera" ? "New gym photo" : "Gym photo"
      );
    } catch (error) {
      if (isMediaPickerCancellation(error)) return;
      toast({
        title:
          source === "camera" ? "Camera unavailable" : "Photos unavailable",
        description:
          "Allow access in your phone Settings, then try again. You can always use the equipment checklist.",
        variant: "destructive",
      });
    }
  };

  const handleSave = async () => {
    if (!user?.uid) {
      toast({ title: "Sign in required", variant: "destructive" });
      return;
    }
    if (!selectedList.length) {
      toast({
        title: "Select your equipment",
        description:
          "Choose at least one item, including open floor space if that is all you have.",
        variant: "destructive",
      });
      return;
    }
    setSaving(true);
    try {
      const exerciseEquipment = deriveExerciseEquipment(selectedList);
      const profileEquipment = gymProfileEquipment(selectedList);
      const source = sourceFor(Boolean(analysis), mediaKind);
      const profileId =
        activeProfileId ??
        globalThis.crypto?.randomUUID?.() ??
        `gym-${Date.now().toString(36)}`;
      const profileName =
        locationName.trim().slice(0, 80) ||
        (savedProfiles.length ? `Gym ${savedProfiles.length + 1}` : "My gym");
      const savedProfile: SavedGymLocation = {
        id: profileId,
        name: profileName,
        inventory: selectedList,
        exerciseEquipment,
        source,
        notes: notes.trim().slice(0, 280),
      };
      const profiles = [
        savedProfile,
        ...savedProfiles.filter((profile) => profile.id !== profileId),
      ].slice(0, 8);
      // Write the subscriber-protected preference first so a permission failure
      // cannot leave only the broader coach profile partially updated.
      await setDoc(
        doc(db, "users", user.uid, "preferences", "gymEquipment"),
        {
          inventory: selectedList,
          exerciseEquipment,
          source,
          locationName: profileName,
          notes: notes.trim().slice(0, 280),
          confirmedByUser: true,
          version: 1,
          activeProfileId: profileId,
          profiles,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await setDoc(
        doc(db, "users", user.uid, "coach", "profile"),
        {
          equipment: profileEquipment,
          equipmentInventory: selectedList,
          programPreferences: {
            equipment:
              profileEquipment === "gym" ? "full_gym" : profileEquipment,
            gymProfileId: profileId,
            gymProfileName: profileName,
          },
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      toast({
        title: "Gym setup saved",
        description: `${selectedList.length} confirmed items will guide future plans.`,
      });
      navigate(returnTo ?? "/programs/customize?gym=1");
    } catch (error) {
      toast({
        title: "Gym setup was not saved",
        description:
          error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-3xl p-6" aria-busy="true">
        <Loader2 className="mx-auto h-6 w-6 animate-spin" />
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-20 md:pb-8">
      <Seo
        title="Set up your gym – MyBodyScan"
        description="Confirm the equipment available for your personalized workout plan."
      />
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-5 sm:px-6">
        <Button
          variant="ghost"
          className="w-fit"
          onClick={() => navigate(returnTo ?? "/programs")}
        >
          <ArrowLeft className="mr-2 h-4 w-4" /> Back
        </Button>

        <Card>
          <CardHeader className="space-y-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Dumbbell className="h-6 w-6" />
            </div>
            <CardTitle className="text-2xl sm:text-3xl">
              What’s in your gym?
            </CardTitle>
            <p className="text-sm leading-6 text-muted-foreground sm:text-base">
              Confirm what you can actually use. Your generated workouts will
              stay within this inventory instead of assuming a full gym.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {!canSaveOrAnalyze && (
              <Alert>
                <AlertTitle>Preview the equipment checklist</AlertTitle>
                <AlertDescription>
                  Sign in to scan your gym or save equipment to a plan.
                </AlertDescription>
              </Alert>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-20 justify-start gap-3 whitespace-normal text-left"
                onClick={() => videoInputRef.current?.click()}
                disabled={analyzing || !canSaveOrAnalyze}
              >
                <Video className="h-5 w-5 shrink-0" />
                <span>
                  <span className="block font-semibold">
                    Record gym walkthrough
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Up to 45 seconds
                  </span>
                </span>
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-20 justify-start gap-3 whitespace-normal text-left"
                onClick={() => {
                  if (usesNativePhotoPicker()) void handleNativePhoto("camera");
                  else photoInputRef.current?.click();
                }}
                disabled={analyzing || !canSaveOrAnalyze}
              >
                <Camera className="h-5 w-5 shrink-0" />
                <span>
                  <span className="block font-semibold">
                    {usesNativePhotoPicker()
                      ? "Take gym photo"
                      : "Add gym photos"}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Use 1–6 clear views
                  </span>
                </span>
              </Button>
            </div>
            {usesNativePhotoPicker() ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  onClick={() => void handleNativePhoto("library")}
                  disabled={analyzing || !canSaveOrAnalyze}
                >
                  Choose a gym photo from library
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  onClick={() => videoLibraryInputRef.current?.click()}
                  disabled={analyzing || !canSaveOrAnalyze}
                >
                  Choose a saved walkthrough video
                </Button>
              </div>
            ) : null}
            <input
              ref={videoInputRef}
              className="sr-only"
              type="file"
              accept="video/*"
              capture="environment"
              aria-label="Record or choose a gym walkthrough video"
              disabled={!canSaveOrAnalyze || analyzing}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0] ?? null;
                event.currentTarget.value = "";
                void handleVideo(file);
              }}
            />
            <input
              ref={videoLibraryInputRef}
              className="sr-only"
              type="file"
              accept="video/*"
              aria-label="Choose a saved gym walkthrough video"
              disabled={!canSaveOrAnalyze || analyzing}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0] ?? null;
                event.currentTarget.value = "";
                void handleVideo(file);
              }}
            />
            <input
              ref={photoInputRef}
              className="sr-only"
              type="file"
              accept="image/*"
              multiple
              aria-label="Choose gym photos"
              disabled={!canSaveOrAnalyze || analyzing}
              onChange={(event) => {
                const files = event.currentTarget.files;
                void handlePhotos(files);
                event.currentTarget.value = "";
              }}
            />
            <p className="text-xs leading-5 text-muted-foreground">
              Your video stays on this device. Sampled still frames are sent
              securely for one-time equipment analysis and are not saved to your
              MyBodyScan account. Avoid filming other people or private
              information.
            </p>
            {analyzing ? (
              <Alert>
                <Loader2 className="h-4 w-4 animate-spin" />
                <AlertTitle>Reviewing gym views</AlertTitle>
                <AlertDescription>
                  Preparing a draft inventory for you to confirm…
                </AlertDescription>
              </Alert>
            ) : mediaLabel ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <CheckCircle2 className="h-4 w-4 text-primary" /> {mediaLabel}
              </div>
            ) : null}
          </CardContent>
        </Card>

        {analysis ? (
          <Alert>
            <CheckCircle2 className="h-4 w-4" />
            <AlertTitle>Review required</AlertTitle>
            <AlertDescription>
              We selected clearly visible equipment. Add anything missed and
              remove anything that is not available before saving.
              {analysis.notes ? ` ${analysis.notes}` : ""}
            </AlertDescription>
          </Alert>
        ) : null}

        {savedProfiles.length ? (
          <Card>
            <CardHeader className="space-y-1">
              <CardTitle>Your saved gyms</CardTitle>
              <p className="text-sm text-muted-foreground">
                Choose today’s location and your workout will use only its
                equipment.
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {savedProfiles.map((profile) => (
                  <Button
                    key={profile.id}
                    type="button"
                    variant={
                      activeProfileId === profile.id ? "default" : "outline"
                    }
                    className="min-h-12 justify-between whitespace-normal"
                    aria-pressed={activeProfileId === profile.id}
                    onClick={() => selectProfile(profile)}
                  >
                    <span className="truncate">{profile.name}</span>
                    <Badge variant="secondary">
                      {profile.inventory.length} items
                    </Badge>
                  </Button>
                ))}
              </div>
              <Button
                type="button"
                variant="ghost"
                onClick={startNewProfile}
                disabled={savedProfiles.length >= 8}
              >
                Add another gym
              </Button>
              {savedProfiles.length >= 8 ? (
                <p className="text-xs text-muted-foreground">
                  Up to eight saved gyms are supported.
                </p>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Confirm available equipment</CardTitle>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {selectedList.length} item{selectedList.length === 1 ? "" : "s"}{" "}
              selected
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            {GROUPS.map((group) => (
              <details
                key={group}
                className="group rounded-xl border bg-card p-3"
                open={expandedGroups.has(group)}
                onToggle={(event) => {
                  const isOpen = event.currentTarget.open;
                  setExpandedGroups((current) => {
                    const next = new Set(current);
                    if (isOpen) next.add(group);
                    else next.delete(group);
                    return next;
                  });
                }}
              >
                <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 font-semibold">
                  <span>{group}</span>
                  <Badge variant="secondary">
                    {
                      GYM_EQUIPMENT.filter(
                        (item) => item.group === group && selected.has(item.id)
                      ).length
                    }{" "}
                    selected
                  </Badge>
                </summary>
                <fieldset className="mt-3 space-y-2">
                  <legend className="sr-only">{group}</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {GYM_EQUIPMENT.filter((item) => item.group === group).map(
                      (item) => {
                        const detection = analysis?.detected.find(
                          (entry) => entry.id === item.id
                        );
                        const uncertain = analysis?.uncertain.find(
                          (entry) => entry.id === item.id
                        );
                        return (
                          <Label
                            key={item.id}
                            className="flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border bg-card px-3 py-3 hover:border-primary"
                          >
                            <Checkbox
                              checked={selected.has(item.id)}
                              onCheckedChange={(checked) =>
                                toggle(item.id, checked === true)
                              }
                              aria-label={item.label}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                                {item.label}
                                {detection ? (
                                  <Badge variant="secondary">Detected</Badge>
                                ) : null}
                                {uncertain ? (
                                  <Badge variant="outline">Check</Badge>
                                ) : null}
                              </span>
                              {(detection || uncertain)?.evidence ? (
                                <span className="mt-1 block text-xs leading-4 text-muted-foreground">
                                  {(detection ?? uncertain)?.evidence}
                                </span>
                              ) : null}
                            </span>
                          </Label>
                        );
                      }
                    )}
                  </div>
                </fieldset>
              </details>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Gym details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="gym-name">Name this setup (optional)</Label>
              <Input
                id="gym-name"
                value={locationName}
                maxLength={80}
                onChange={(event) => setLocationName(event.target.value)}
                placeholder="Apartment gym"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="gym-notes">Anything else we should know?</Label>
              <Textarea
                id="gym-notes"
                value={notes}
                maxLength={280}
                rows={3}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Busy after work, no safe place for floor deadlifts…"
              />
            </div>
          </CardContent>
        </Card>

        <div className="sticky bottom-20 z-10 rounded-xl border bg-background/95 p-3 shadow-lg backdrop-blur md:bottom-4">
          <Button
            className="min-h-12 w-full"
            onClick={handleSave}
            disabled={
              !canSaveOrAnalyze ||
              saving ||
              analyzing ||
              selectedList.length === 0
            }
          >
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {saving ? "Saving gym setup…" : "Save and personalize my plan"}
          </Button>
        </div>
      </main>
    </div>
  );
}
