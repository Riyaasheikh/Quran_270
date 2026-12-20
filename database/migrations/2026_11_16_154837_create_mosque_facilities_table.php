<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('mosque_facilities', function (Blueprint $table) {
            $table->id();
            $table->string('osm_id')->unique(); // e.g., "node_123456" or "way_789012"
            $table->string('name');
            $table->decimal('latitude', 10, 7);
            $table->decimal('longitude', 10, 7);

            // Community-Verified Congregational Facilities
            $table->boolean('has_women_section')->default(false);
            $table->boolean('has_wudu_area')->default(true);
            $table->boolean('has_wheelchair_access')->default(false);
            $table->boolean('has_parking')->default(false);
            $table->boolean('has_ac')->default(false);
            $table->boolean('has_jumuah')->default(true);

            // Local Iqamah / Jama'ah Times (HH:MM format)
            $table->string('fajr_jamaah', 10)->nullable();
            $table->string('dhuhr_jamaah', 10)->nullable();
            $table->string('asr_jamaah', 10)->nullable();
            $table->string('maghrib_jamaah', 10)->nullable();
            $table->string('isha_jamaah', 10)->nullable();
            $table->string('jumuah_jamaah', 10)->nullable();

            $table->unsignedInteger('verifications_count')->default(1);
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mosque_facilities');
    }
};